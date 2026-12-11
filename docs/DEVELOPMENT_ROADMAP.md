# Dokkan AI (دكّان AI) — Development Roadmap

**Document Role:** Milestone Execution Plan & Post-Competition Scaling Roadmap  
**Confirmed Supabase Project Ref:** `shmpytsbfquctkqdtcis`  
**Last Updated:** `2026-12-11`  
**Back to Hub:** [SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md](./SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md)

> [!NOTE]
> **Production Status Update (`2026-12-11`):** Core competition milestones — DB hardening & atomic order/DM/advisor RPCs, 5 Supabase Edge Functions (`ai-advisor`, `instagram-send-dm`, `instagram-webhook-ingest`, `send-web-push`, `send-order-email`), Supabase-backed n8n Sales Bot & AI Advisor workflows, Realtime inbox/orders, and the 7-page React/PWA Merchant Dashboard (`https://dokkan-ai-jo.web.app`) — are **LIVE in production**. Remaining post-competition roadmap items focus on public Meta App Review and self-service multi-merchant OAuth onboarding.

---

## Milestone Overview

| Milestone | Focus Area | Primary Deliverable | Status |
| :--- | :--- | :--- | :--- |
| **M1** | Database Hardening & RPC Verification | `oauth_states` table, `acquire_customer_lock` RPC, order-cancel stock-restore RPC, baseline migration pull, multi-session concurrency tests | `PLANNED` |
| **M2** | Supabase Edge Functions & Instagram Token Lifecycle | `instagram-oauth-start`, `instagram-oauth-callback`, `instagram-send-dm`, `instagram-refresh-tokens`, AES-256-GCM encryption | `PLANNED` |
| **M3** | Meta App Dashboard & Multi-Tenant Webhook Foundation | Verify Meta App config, register redirect URI, raw-body `X-Hub-Signature-256` verification, immediate `200 OK` ingestion | `PLANNED` |
| **M4** | n8n Migration to Supabase (Core DM & Persistent Memory) | Rebuild Instagram DM workflow on Supabase (`customers`, `conversations`, `messages`, `customer_locks`, `processed_webhook_events`) | `PLANNED` |
| **M5** | AI Sales Agent, Atomic Orders & Transient Image Matching | Connect AI Agent to `public.products`, `place_order_atomic`, human handoff (`mode='human'`), transient-only image matching | `PLANNED` |
| **M6** | Merchant Web Dashboard (Frontend MVP) | Auth, Onboarding & Connect Instagram, Products/Images CRUD, Orders Approval, Live Inbox & Handoff, Notifications | `PLANNED` |
| **M7** | Daily Reports, AI Business Advisor & Global Error Handler | Per-store `daily_reports` scheduler, AI Business Advisor workflow, n8n Global Error Handler, cleanup `pg_cron` jobs | `PLANNED` |
| **M8** | Meta App Review, Load/Security Testing & Production Launch | Business Verification, Advanced Access (`instagram_business_basic`, `instagram_business_manage_messages`), Live Mode, retire legacy n8n | `PLANNED` |

---

## Milestone 1: Database Hardening, Missing Helper Objects & RPC Testing

- **Objective:** Close the remaining small database gaps and verify `place_order_atomic` under true concurrent load before connecting n8n and Edge Functions.
- **Tasks:**
  1. Pull baseline schema snapshot or commit baseline migrations so all 5 live migrations are represented in Git.
  2. Create migration adding `public.oauth_states` (`id`, `nonce_hash` UNIQUE, `store_id`, `user_id`, `expires_at`, `consumed_at`, `created_at`; RLS enabled with 0 policies).
  3. Create migration adding `public.acquire_customer_lock(p_store_id, p_customer_id, p_ttl_seconds)` and `public.release_customer_lock(...)` RPCs (`service_role` only).
  4. Create migration adding merchant order management RPCs (e.g., `approve_order` and `cancel_order_and_restore_stock`) so cancelled orders safely restore `products.stock_quantity`.
  5. Revoke `EXECUTE` on `public.rls_auto_enable` from `PUBLIC`, `anon`, and `authenticated` to clear the Advisor warning.
  6. Enable Supabase Realtime publication selectively on `messages`, `conversations`, `orders`, and `notifications` when ready for Dashboard subscriptions.
- **Dependencies:** Confirmed access to `shmpytsbfquctkqdtcis` and Supabase CLI.
- **Expected Result:** Complete, production-ready database layer with zero missing backend RPCs.
- **Acceptance Criteria:** All new migrations applied and recorded in `schema_migrations`; zero ERROR/WARN Advisor items except expected `get_my_store_id`.
- **Risks:** Concurrent lock contention if `customer_locks` TTL is misconfigured.
- **Testing Requirements:** Run parallel multi-session concurrency test on `place_order_atomic` (2 simultaneous orders competing for last 1 unit of stock — exactly 1 succeeds, 1 fails cleanly) and live HTTP PostgREST RPC test.

---

## Milestone 2: Supabase Edge Functions & Instagram Token Lifecycle

- **Objective:** Implement secure, zero-token-exposure Instagram OAuth, AES-256-GCM token storage, outbound DM proxying, and proactive token refresh.
- **Tasks:**
  1. Provision Edge Function Secrets in `shmpytsbfquctkqdtcis`: `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`, `META_APP_SECRET`, `WEBHOOK_VERIFY_TOKEN`, `TOKEN_ENCRYPTION_KEY_V1`, `OAUTH_STATE_HMAC_SECRET`, `INTERNAL_PROXY_SECRET`.
  2. Build and deploy shared crypto helper (`encryptToken` / `decryptToken` using Web Crypto AES-256-GCM with `store_id` AAD and `v1:` prefix).
  3. Build and deploy `instagram-oauth-start` (validates Supabase JWT → verifies `public.users` ownership → inserts `oauth_states` → returns `www.instagram.com/oauth/authorize` URL).
  4. Build and deploy `instagram-oauth-callback` (verifies HMAC state → atomically consumes `oauth_states` → exchanges short → long-lived token → calls `POST graph.instagram.com/v27.0/{ig-user-id}/subscribed_apps` → encrypts & upserts `store_tokens` → updates `stores`).
  5. Build and deploy `instagram-send-dm` (authenticates internal caller → decrypts `store_tokens` → calls `graph.instagram.com/me/messages` → handles `code: 190` revocation by deleting dead token + inserting `notifications(type='token_expiring')` WITHOUT changing `stores.ai_enabled`).
  6. Build and deploy `instagram-refresh-tokens` (refreshes unexpired tokens aged ≥ 24h expiring within 14 days).
- **Dependencies:** Milestone 1 (`oauth_states`), Meta Developer App credentials (`INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`).
- **Expected Result:** End-to-end encrypted token lifecycle operational with zero plaintext tokens in DB or n8n.
- **Acceptance Criteria:** Test store connects via Instagram Login, token stored encrypted in `store_tokens`, `instagram-send-dm` delivers a DM, replayed OAuth `state` is rejected with `400/403`.
- **Risks:** Confusing `INSTAGRAM_APP_SECRET` with `META_APP_SECRET`; mismatched redirect URI.
- **Testing Requirements:** Unit tests for AES-GCM AAD mismatch rejection; integration tests for OAuth replay rejection, token refresh, and simulated `code: 190` revocation.

---

## Milestone 3: Meta App Dashboard & Multi-Tenant Webhook Ingestion

- **Objective:** Establish a secure, fast, multi-tenant webhook receiver that verifies `X-Hub-Signature-256`, responds `200 OK` immediately, and deduplicates events.
- **Tasks:**
  1. Audit the Meta Developer App Dashboard manually (confirm Business app type, Instagram Login product, webhook fields `messages` & `messaging_postbacks`, and exact redirect URI).
  2. Implement raw-body `X-Hub-Signature-256` verification (`META_APP_SECRET`) and secret-backed `GET` challenge verification (`WEBHOOK_VERIFY_TOKEN`) — recommended as a thin Supabase Edge Function (`instagram-webhook-ingest`) that validates, inserts `processed_webhook_events`, returns `200 OK`, and dispatches asynchronously to n8n.
  3. Rotate the previously hardcoded n8n webhook verify token.
- **Dependencies:** Milestone 2 secrets; manual Meta Developer App Dashboard inspection.
- **Expected Result:** Forged webhooks are rejected (`401`), valid webhooks return `200 OK` in `< 500ms`, and duplicate deliveries are dropped cleanly.
- **Acceptance Criteria:** Live Meta test DM triggers exactly one downstream processing run; tampered payload signature returns `401`.
- **Risks:** Parsing JSON before HMAC computation alters bytes and breaks signature verification (must verify raw bytes).
- **Testing Requirements:** Automated tests with valid HMAC, invalid HMAC, duplicate `mid`, echo message (`is_echo: true`), and GET challenge.

---

## Milestone 4: n8n Migration to Supabase (Core DM & Persistent Memory)

- **Objective:** Replace the legacy 104-node Data-Table workflow (`rMrAnAjRY91TE9oi`) with a clean, modular, multi-tenant Supabase-backed Instagram DM workflow.
- **Tasks:**
  1. Build tenant lookup node querying `public.stores` by `instagram_account_id` (`is_active = true`).
  2. Upsert `public.customers` (`store_id`, `channel = 'instagram'`, `external_id`) and open `public.conversations`.
  3. Persist every inbound customer message and outbound AI reply into `public.messages` (`external_mid` deduplication) and update `conversations.last_message_at`.
  4. Enforce gate: proceed to AI only if `stores.ai_enabled = true` AND `conversations.mode = 'ai'`.
  5. Integrate `acquire_customer_lock` / `release_customer_lock` with guaranteed release on both success and error paths.
  6. Remove all legacy WhatsApp, Telegram, voice-note, `Number(store_id)`, and n8n Data Table nodes.
- **Dependencies:** Milestones 1, 2, and 3.
- **Expected Result:** Multi-tenant DM ingestion with persistent PostgreSQL memory across at least 2 independent test stores.
- **Acceptance Criteria:** Messages from Store A and Store B never mix; setting `conversations.mode = 'human'` immediately silences AI replies; n8n restarts do not lose conversation context.
- **Risks:** Orphaned locks if error branch skips release (mitigated by TTL + error handler).
- **Testing Requirements:** Two-store isolation test; rapid-burst 5-message test; human-mode silence test.

---

## Milestone 5: AI Sales Agent, Atomic Orders & Transient Image Matching

- **Objective:** Connect the AI Sales Agent to live Supabase product catalogs, atomic order placement, human handoff, and privacy-safe image matching.
- **Tasks:**
  1. Configure verified production LLM model (replacing unverified `gpt-6-luna`) with structured Arabic/English soft-selling system prompt.
  2. Wire AI tools strictly scoped by `store_id`:
     - `search_products` → reads active `public.products` and signed URLs for `product_images` if needed.
     - `place_order` → calls `POST /rest/v1/rpc/place_order_atomic` with `p_source_message_id = inbound_mid`.
     - `handoff_to_human` → sets `conversations.mode = 'human'`, `handoff_reason`, and inserts `notifications(type='handoff')`.
  3. Implement transient in-memory vision matching for customer-sent product images (no Storage upload, no DB URL storage, no Telegram forwarding).
  4. Enforce prompt rule: orders are always communicated as **received and pending merchant confirmation**.
  5. Route all outbound AI replies through `instagram-send-dm` Edge Function.
- **Dependencies:** Milestone 4.
- **Expected Result:** Customers can browse, send a product photo, and place multi-item orders with atomic stock deduction and merchant notifications.
- **Acceptance Criteria:** Multi-item order deducts exact stock, creates `pending` order + `new_order` notification + `low_stock` notification when threshold crossed; unmatched customer image triggers handoff without storing the image.
- **Risks:** AI hallucinating product IDs or prices (mitigated by server-side validation and authoritative DB pricing in `place_order_atomic`).
- **Testing Requirements:** End-to-end DM order flow, insufficient-stock rejection test, idempotent duplicate-`mid` retry test, unmatched-image privacy audit.

---

## Milestone 6: Merchant Web Dashboard (Frontend MVP)

- **Objective:** Build and deploy the merchant-facing web application (currently absent from this repository) using Supabase Auth, RLS, Storage, Realtime, and Edge Functions.
- **Tasks:**
  1. Initialize frontend repository/app (e.g., Next.js / React + TypeScript + `@supabase/supabase-js`) and configure production hosting domain.
  2. Implement Supabase Auth login/signup and store onboarding (solo/SMB owner flow — no staff-management UI).
  3. Implement **Settings & Instagram Connection** page calling `instagram-oauth-start`, displaying `ig_username`, `token_expires_at` status badge, `ai_enabled` toggle, and `low_stock_threshold`.
  4. Implement **Products & Images CRUD** uploading directly to private `product-images` bucket (`{store_id}/{product_id}/{filename}`) and managing `product_images.is_primary`.
  5. Implement **Orders Management** view for approving (`pending → confirmed`), shipping, delivering, or cancelling orders (with stock restore RPC).
  6. Implement **Live Inbox & Human Handoff** view (Realtime `conversations` + `messages`, toggle `mode` between `ai` and `human`, send manual replies via `instagram-send-dm` with `HUMAN_AGENT` tag support when applicable).
  7. Implement **Notifications Center** (`new_order`, `low_stock`, `handoff`, `token_expiring`) and **Dashboard KPIs**.
- **Dependencies:** Milestones 1–5; hosting domain decision for OAuth callback redirect.
- **Expected Result:** Merchants can self-onboard, connect Instagram, manage inventory, approve orders, and take over chats without touching n8n or Supabase Studio.
- **Acceptance Criteria:** Two test merchants logged in simultaneously see strictly their own data; image upload/view works with private signed URLs; order approval updates status cleanly.
- **Risks:** Exposing `service_role` key in frontend bundle (strictly forbidden — use `anon`/publishable key + user JWT only).
- **Testing Requirements:** RLS cross-tenant penetration test via browser JWT; E2E onboarding, product upload, order approval, and human reply tests.

---

## Milestone 7: Daily Reports, AI Business Advisor & Operational Reliability

- **Objective:** Deliver merchant analytics workflows and production observability while eliminating legacy Telegram workflows.
- **Tasks:**
  1. Rebuild `التقرير الصباحي للتاجر` (`ZdDcK7rMnjv4cDc7`) against Supabase: iterate active `public.stores`, compute yesterday's/today's KPIs per store, and upsert `public.daily_reports`.
  2. Build **AI Business Advisor** workflow querying a single store's `daily_reports`, `orders`, `order_items`, and `products` to generate actionable insights surfaced in the Dashboard.
  3. Build n8n **Global Error Handler** (`Error Trigger`) logging sanitized error details and ensuring no stuck `customer_locks`.
  4. Schedule `pg_cron` jobs for daily `instagram-refresh-tokens` invocation and pruning expired `oauth_states`, `customer_locks`, and old `processed_webhook_events`.
  5. Enable aggressive n8n execution-log pruning for PII hygiene.
- **Dependencies:** Milestones 4, 5, and 6.
- **Expected Result:** Automated per-store daily summaries, on-demand AI business insights, and resilient error recovery.
- **Acceptance Criteria:** `daily_reports` populated accurately for multiple stores with zero cross-tenant leakage; simulated workflow failure triggers Error Handler without leaking secrets.
- **Risks:** Timezone edge cases for daily report cutoffs.
- **Testing Requirements:** Multi-store report accuracy verification; forced error trigger test.

---

## Milestone 8: Meta App Review, Security Audit & Production Launch

- **Objective:** Transition Meta Developer App from Development Mode (Standard Access) to Live Mode (Advanced Access) and decommission legacy prototype infrastructure.
- **Tasks:**
  1. Publish public **Privacy Policy**, **Terms of Service**, and **Data Deletion Instructions/Callback** on production domain.
  2. Complete **Meta Business Verification**.
  3. Submit **Meta App Review** for `instagram_business_basic` and `instagram_business_manage_messages` with screencasts demonstrating merchant OAuth, DM receipt, AI/human replies, and disconnect/revocation.
  4. Switch Meta App to **Live Mode**.
  5. Deactivate and archive legacy n8n workflows (`rMrAnAjRY91TE9oi`, `ZdDcK7rMnjv4cDc7`, `REYggVyflTpTm9Gi`, `YIVYpuWY6cpm8929`), delete legacy n8n Data Tables, and delete unused static Instagram/Telegram/WhatsApp credentials.
- **Dependencies:** Milestones 1–7 complete and verified with test accounts.
- **Expected Result:** Publicly launchable multi-tenant SmartBiz AI SaaS platform.
- **Acceptance Criteria:** An external Instagram Professional account (not listed as an App Tester) successfully connects, receives AI DM replies, places a pending order, and appears in the Merchant Dashboard.
- **Risks:** Meta App Review rejection if screencast does not clearly show end-to-end value or if `HUMAN_AGENT` policy is misused.
- **Testing Requirements:** External beta merchant smoke test; full security checklist sign-off (RLS, signature check, zero plaintext tokens, zero secret leaks).
