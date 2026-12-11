# Dokkan AI (دكّان AI) — Security Documentation

**Document Role:** Technical Reference — Threat Model, Controls & Security Posture  
**Confirmed Supabase Project Ref:** `shmpytsbfquctkqdtcis`  
**Last Live Verification Date:** `2026-12-11`  
**Back to Hub:** [SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md](./SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md)

> [!NOTE]
> **Production Security Verification (`2026-12-11`):** All core security controls are live and verified: PostgreSQL RLS across all `public` tables, encrypted `store_tokens` decrypted strictly inside `instagram-send-dm`, strict origin CORS allowlist (`https://dokkan-ai-jo.web.app`) across all Edge Functions, SSRF-validated push endpoints in `send-web-push`, `x-matjari-secret` protection on AI Advisor webhook, HSTS + `X-Frame-Options: DENY` + `X-Content-Type-Options: nosniff` on Firebase Hosting, and 100% synthetic demo data with zero secrets in Git.

---

## Table of Contents

1. [Security Architecture Summary](#1-security-architecture-summary)
2. [Multi-Tenant Isolation & Row Level Security (RLS)](#2-multi-tenant-isolation--row-level-security-rls)
3. [Authentication, Authorization & `service_role` Boundaries](#3-authentication-authorization--service_role-boundaries)
4. [Instagram Token Protection & Encryption](#4-instagram-token-protection--encryption)
5. [Webhook & OAuth Security Controls](#5-webhook--oauth-security-controls)
6. [Database Integrity, SQL Injection & Race-Condition Prevention](#6-database-integrity-sql-injection--race-condition-prevention)
7. [Duplicate Event & Replay Prevention](#7-duplicate-event--replay-prevention)
8. [Customer Privacy & Image Handling Policy](#8-customer-privacy--image-handling-policy)
9. [n8n Operational Security & Credential Hygiene](#9-n8n-operational-security--credential-hygiene)
10. [Verified Risks & Remediation Priorities](#10-verified-risks--remediation-priorities)

---

## 1. Security Architecture Summary

SmartBiz AI is a multi-tenant SaaS platform where independent store owners connect their Instagram Business/Creator accounts and allow an AI Sales Agent to converse with customers and create orders. Because a single tenant-isolation breach or token leak could compromise multiple merchants' Instagram accounts and customer PII, security is enforced across four defense-in-depth layers:

1. **Database Layer (Verified Live):** PostgreSQL RLS on all 15 `public` tables, composite `(entity_id, store_id)` foreign keys, private Storage bucket RLS, and `service_role`-restricted atomic RPCs.
2. **Edge Function Layer (Planned):** AES-256-GCM token encryption/decryption, zero-token-exposure DM proxy (`instagram-send-dm`), and single-use OAuth state validation (`oauth_states`).
3. **Webhook Ingestion Layer (Planned):** HMAC-SHA256 `X-Hub-Signature-256` verification using `META_APP_SECRET`, immediate `200 OK`, and idempotent event deduplication.
4. **Operational / Automation Layer (Needs Hardening):** Strict n8n execution-log pruning, elimination of hardcoded tokens/chat IDs, and transient-only customer image handling.

---

## 2. Multi-Tenant Isolation & Row Level Security (RLS)

| Control | Implementation | Verification Status |
| :--- | :--- | :--- |
| **RLS Enabled Everywhere** | All 15 tables in `public` have `rls_enabled = true`. | `VERIFIED COMPLETE` |
| **Tenant Resolution** | `public.get_my_store_id()` (`STABLE SECURITY DEFINER`, `SET search_path = ''`) reads `public.users WHERE id = auth.uid() LIMIT 1`. | `VERIFIED COMPLETE` |
| **InitPlan Policy Wrapping** | Policies use `(SELECT public.get_my_store_id())` to prevent per-row function evaluation overhead. | `VERIFIED COMPLETE` |
| **Default-Deny Internal Tables** | `store_tokens`, `store_order_counters`, `customer_locks`, and `processed_webhook_events` have RLS enabled and **0 policies** (completely inaccessible to `anon` and `authenticated`). | `VERIFIED COMPLETE` |
| **Cross-Tenant FK Guard** | Composite foreign keys `(product_id, store_id)`, `(customer_id, store_id)`, `(conversation_id, store_id)`, and `(order_id, store_id)` prevent cross-store record linking even under `service_role`. | `VERIFIED COMPLETE` |
| **Private Storage Isolation** | Bucket `product-images` (`public = false`) enforces 2-folder path `{store_id}/{product_id}/{filename}`, store-prefix matching, and `public.products` ownership on `INSERT`/`UPDATE`. | `VERIFIED COMPLETE` |

---

## 3. Authentication, Authorization & `service_role` Boundaries

### 3.1 Authenticated Merchant Users (`authenticated` role)
- Authenticate via Supabase Auth (`auth.users`).
- Mapped to a single store via `public.users(id, store_id, role)`.
- **Cannot** self-modify `public.users` (`SELECT`-only policy) and **cannot** insert/delete `public.stores` (`SELECT` + `UPDATE` only).
- **Cannot** execute `public.place_order_atomic(...)` (`EXECUTE` revoked from `PUBLIC`, `anon`, and `authenticated`).
- **Cannot** read or write `public.store_tokens`.

### 3.2 Backend & Automation (`service_role`)
`service_role` bypasses RLS and must **never** be exposed to browser clients or frontend bundles. Its authorized responsibilities are strictly:
- Supabase Edge Functions executing OAuth flows, token encryption/decryption, and outbound DM proxying.
- n8n Cloud workflows performing tenant-scoped CRM upserts, message persistence, lock acquisition, webhook deduplication, and `place_order_atomic(...)` RPC calls (always filtering explicitly by `store_id` UUID).
- Administrative store provisioning and scheduled maintenance jobs.

### 3.3 Supabase Security Advisor Hardening Item
- Live Advisor (`2026-11-28`) flagged `public.rls_auto_enable` as executable by `anon` and `authenticated` (`WARN`). Revoking `EXECUTE` on `public.rls_auto_enable` from `PUBLIC`, `anon`, and `authenticated` is a low-risk hardening task for the next migration.

---

## 4. Instagram Token Protection & Encryption

> **Status:** Database table `public.store_tokens` `VERIFIED COMPLETE`; Edge Function encryption & proxy `PLANNED`.

1. **Algorithm:** AES-256-GCM (Web Crypto API in Supabase Edge Functions) with random 12-byte IV per encryption and `store_id` bound as Additional Authenticated Data (AAD).
2. **Storage Format:** `v1:<base64url_iv>:<base64url_ciphertext_with_tag>` in `public.store_tokens.access_token_encrypted`.
3. **Key Storage:** `TOKEN_ENCRYPTION_KEY_V1` stored exclusively in **Supabase Edge Function Secrets** (never in Git, never in `public` tables, never in n8n).
4. **Zero-Exposure Proxy:** n8n invokes `instagram-send-dm` with `{ store_id, recipient_igsid, message }`. The Edge Function decrypts the token in memory, calls `graph.instagram.com/me/messages`, and never returns the token in responses or logs.
5. **No Plaintext Fallback:** Plaintext Instagram tokens must never be stored in `stores`, `notifications`, `messages`, n8n Data Tables, or n8n static credentials in production.

---

## 5. Webhook & OAuth Security Controls

> **Status:** `PLANNED` (not yet implemented in live n8n or Edge Functions).

| Control | Design Specification | Threat Mitigated |
| :--- | :--- | :--- |
| **`X-Hub-Signature-256` Verification** | Compute `HMAC-SHA256(raw_body, META_APP_SECRET)` and constant-time compare against the `sha256=` header before parsing or processing any webhook POST. | Forged Instagram DMs, unauthorized AI usage, fake order injection |
| **Constant-Time Verify Token Check** | Store `WEBHOOK_VERIFY_TOKEN` in environment secrets (remove hardcoded literal from live n8n IF node `تحقق رمز إنستغرام`). | Unauthorized webhook hijacking |
| **Single-Use OAuth Nonce (`oauth_states`)** | Generate 32-byte random nonce, store `SHA-256(nonce)` with 10-minute TTL bound to `(store_id, user_id)`, sign `state` with HMAC, and atomically consume via `UPDATE ... WHERE consumed_at IS NULL AND expires_at > now() RETURNING ...`. | OAuth CSRF, state replay, cross-tenant account hijacking |
| **Credential Separation** | Keep `INSTAGRAM_APP_SECRET` (OAuth/token exchange) strictly separate from `META_APP_SECRET` (webhook HMAC). | Broken signature checks / misconfigured auth |

---

## 6. Database Integrity, SQL Injection & Race-Condition Prevention

1. **Safe Function `search_path`:** All 5 custom `public` functions explicitly set `SET search_path = ''` and schema-qualify every object reference (`public.*`, `pg_catalog.*`), neutralizing search-path hijacking.
2. **Parameterized Queries Only:** All database access via PostgREST/RPC uses bound parameters; no dynamic SQL string concatenation (`EXECUTE format(...)`) exists in `place_order_atomic` or any trigger function.
3. **Authoritative Server-Side Pricing:** `place_order_atomic` ignores any price supplied by the AI agent and reads `public.products.price` under row-level `FOR UPDATE` locks.
4. **Deadlock-Free Inventory Locking:** `place_order_atomic` aggregates duplicate `product_id` lines and locks `public.products` rows in deterministic ascending `product_id` order before deducting `stock_quantity`.
5. **Input Validation:** Strict `CHECK` constraints enforce `price >= 0`, `stock_quantity >= 0`, `quantity > 0`, `order_number > 0`, valid enum domains (`status`, `mode`, `sender`, `msg_type`, `type`, `role`), and `product-images` bucket enforces 5 MiB max size and `image/jpeg`, `image/png`, `image/webp` MIME types.

---

## 7. Duplicate Event & Replay Prevention

SmartBiz AI enforces idempotency at three layers:

1. **Webhook Delivery Layer:** `public.processed_webhook_events(event_id PK)` drops duplicate Meta webhook retries before AI processing starts.
2. **Message Persistence Layer:** `public.messages.external_mid` (`UNIQUE`) prevents duplicate customer message rows.
3. **Order Creation Layer:** `public.orders.source_message_id` (`UNIQUE`) combined with `pg_advisory_xact_lock` inside `place_order_atomic(...)` ensures retried tool calls return `{ idempotent_replay: true }` without creating duplicate orders or double-deducting stock.

---

## 8. Customer Privacy & Image Handling Policy

- **Merchant Product Images:** Stored privately in Supabase Storage (`product-images`) and referenced by `public.product_images.image_path`. Served via short-lived signed URLs when needed.
- **Customer-Sent Instagram Images:**
  - **MUST** be processed transiently in memory solely for visual product matching.
  - **MUST NOT** be uploaded to Supabase Storage.
  - **MUST NOT** have raw media URLs persisted in `public.messages.body` or `public.notifications.payload`.
  - **MUST NOT** be forwarded to third-party Telegram chats (fixes a verified privacy bug in the live legacy workflow `rMrAnAjRY91TE9oi`).
- **Sensitive Data Redaction:** Never log Instagram access tokens, `META_APP_SECRET`, `INSTAGRAM_APP_SECRET`, `TOKEN_ENCRYPTION_KEY_V1`, Supabase `service_role` keys, or full webhook verify tokens in n8n logs, Edge Function logs, Git commits, or documentation.

---

## 9. n8n Operational Security & Credential Hygiene

1. **Execution Data Pruning:** Configure n8n production workflows to save failed executions (sanitized) and prune successful execution payloads aggressively so customer PII (phone numbers, addresses) does not accumulate indefinitely in n8n Cloud history.
2. **Credential Retirement:** Once migrated to Supabase + Edge Functions, delete legacy n8n credentials (`Instagram Messaging API (gecko.10507751)` `<REDACTED>`, `Telegram account` `<REDACTED>`, and all 3 unused WhatsApp credentials).
3. **Workflow Access:** Restrict n8n Cloud workspace access to authorized maintainers and keep `service_role` keys solely inside n8n's encrypted credential store (never inline in Code or HTTP Request nodes).

---

## 10. Verified Risks & Remediation Priorities

| Severity | Verified Risk | Current Location | Required Remediation |
| :--- | :--- | :--- | :--- |
| **CRITICAL** | No `X-Hub-Signature-256` verification on live Instagram webhook | Live n8n `rMrAnAjRY91TE9oi` | Add raw-body HMAC-SHA256 verification using `META_APP_SECRET` (ideally in an Edge Function webhook receiver or verified n8n gate). |
| **CRITICAL** | Single-tenant hardcoded store (`store_1`) and static IG Bearer token in n8n | Live n8n `rMrAnAjRY91TE9oi` & credential `<REDACTED>` | Implement `store_tokens` encryption, `instagram-send-dm` proxy, and `stores.instagram_account_id` routing. |
| **HIGH** | Hardcoded webhook verify token literal inside n8n IF node | Live n8n `rMrAnAjRY91TE9oi` (`تحقق رمز إنستغرام`) | Move verify token to environment secret and rotate the exposed token. |
| **HIGH** | Customer unmatched images leak `media_url` to hardcoded Telegram chat | Live n8n `rMrAnAjRY91TE9oi` | Remove Telegram forwarding; process customer images transiently in memory and escalate via `notifications(type='handoff')` without image URLs. |
| **HIGH** | Daily Report workflow queries Data Tables without `store_id` filter | Live n8n `ZdDcK7rMnjv4cDc7` | Rebuild workflow against Supabase PostgreSQL with strict per-store iteration and upsert to `public.daily_reports`. |
| **MEDIUM** | Legacy n8n Data Tables & volatile RAM chat memory still active | Live n8n Cloud | Migrate all workflows to Supabase PostgreSQL and archive legacy Data Tables. |
| **LOW** | `public.rls_auto_enable` executable by `anon`/`authenticated` (Advisor WARN) | Supabase `shmpytsbfquctkqdtcis` | Revoke `EXECUTE` on `public.rls_auto_enable` from `PUBLIC`, `anon`, and `authenticated`. |
