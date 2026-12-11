# Dokkan AI (دكّان AI) — Instagram API Integration Architecture

**Document Role:** Technical Reference — Multi-Tenant Instagram Messaging & Token Lifecycle  
**Confirmed Supabase Project Ref:** `shmpytsbfquctkqdtcis`  
**Last Live Verification Date:** `2026-12-11`  
**Back to Hub:** [SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md](./SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md)

> [!NOTE]
> **Production Status Update (`2026-12-11`):** Encrypted `store_tokens` storage (AES-256-GCM), the `instagram-send-dm` Edge Function proxy (supporting both n8n automated replies and authenticated Merchant Dashboard manual replies with `code: 190` revocation handling), `instagram-webhook-ingest` (`X-Hub-Signature-256`), and the Supabase-backed Instagram Sales Bot (`n8n/instagram-sales-bot.json`) are **LIVE in production**. Self-service public Instagram OAuth onboarding (`oauth-start`/`oauth-callback`) is queued for post-competition Meta App Review.

---

## Table of Contents

1. [API Track Selection: Why Instagram API with Instagram Login](#1-api-track-selection-why-instagram-api-with-instagram-login)
2. [Current Prototype vs. Target Production Architecture](#2-current-prototype-vs-target-production-architecture)
3. [Verified Official Meta Endpoints & Credentials](#3-verified-official-meta-endpoints--credentials)
4. [Instagram OAuth Flow (Planned)](#4-instagram-oauth-flow-planned)
5. [OAuth State & CSRF Replay Protection (`oauth_states`)](#5-oauth-state--csrf-replay-protection-oauth_states)
6. [Token Encryption, Storage & Proxy Architecture](#6-token-encryption-storage--proxy-architecture)
7. [Token Lifecycle: Expiration, Refresh & Revocation Handling](#7-token-lifecycle-expiration-refresh--revocation-handling)
8. [Per-Account Webhook Subscription & Verification](#8-per-account-webhook-subscription--verification)
9. [Instagram Messaging Windows & Policy Rules](#9-instagram-messaging-windows--policy-rules)
10. [Meta Production Readiness & App Review Requirements](#10-meta-production-readiness--app-review-requirements)

---

## 1. API Track Selection: Why Instagram API with Instagram Login

Meta offers two distinct tracks for Instagram Messaging:

| Track | Facebook Page Required? | Suitable for SmartBiz AI SaaS? | Status in Project |
| :--- | :--- | :--- | :--- |
| **Instagram API with Facebook Login** (Messenger Platform) | Yes — every merchant must link a Facebook Page to their IG Professional account | Higher onboarding friction for SMBs | Used in legacy single-store n8n prototype & `.agents/skills/instagram-meta-n8n-setup/SKILL.md` |
| **Instagram API with Instagram Login** (`instagram_business_*` scopes) | **No** — merchants authenticate directly with their Instagram Business or Creator account | **Yes (Selected Target)** — lowest friction for multi-tenant SaaS onboarding | `PLANNED` (architecture finalized in Phase 2A/2A.1/2B) |

---

## 2. Current Prototype vs. Target Production Architecture

| Capability | Current Live State (`2026-11-28`) | Target Multi-Tenant State | Status |
| :--- | :--- | :--- | :--- |
| **Connected Accounts** | 1 hardcoded test account (`17841462298740920`, FB Page `1501903922997183`) | Unlimited stores, each linked via `stores.instagram_account_id` | `PLANNED` |
| **Merchant OAuth Onboarding** | Manual token pasted into n8n credential `<REDACTED>` | Self-service "Connect Instagram" button → Edge Function OAuth flow | `PLANNED` |
| **Token Storage** | n8n static Bearer credential | Encrypted AES-256-GCM in `public.store_tokens.access_token_encrypted` | `PLANNED` |
| **Outbound DM Sending** | n8n HTTP Request using static credential | n8n calls Supabase Edge Function `instagram-send-dm` (n8n never sees plaintext tokens) | `PLANNED` |
| **Webhook Signature Verification** | None (`X-Hub-Signature-256` not checked) | Mandatory HMAC-SHA256 verification on raw POST body using `META_APP_SECRET` | `PLANNED` |
| **Meta App Dashboard Status** | Not directly inspectable via tools | Must be verified manually in Meta for Developers | `UNKNOWN / NEEDS INVESTIGATION` |
| **Frontend OAuth Callback Route** | No frontend application exists in this repository | Hosted on future Merchant Web App domain (or Edge Function redirect bridge until frontend deploys) | `PLANNED` |

---

## 3. Verified Official Meta Endpoints & Credentials

### 3.1 Official Endpoints (Verified Against Meta Documentation)

| Step | HTTP Method & Exact URL | Auth / Credentials Required | Purpose |
| :--- | :--- | :--- | :--- |
| **1. Authorization Redirect** | `GET https://www.instagram.com/oauth/authorize` | `client_id = INSTAGRAM_APP_ID`, `redirect_uri`, `response_type=code`, `scope`, `state` | Redirects store owner to Instagram Login consent screen. (Note: host is `www.instagram.com`, NOT `api.instagram.com`.) |
| **2. Code → Short-Lived Token (1h)** | `POST https://api.instagram.com/oauth/access_token` | `client_id = INSTAGRAM_APP_ID`, `client_secret = INSTAGRAM_APP_SECRET`, `grant_type=authorization_code`, `redirect_uri`, `code` | Exchanges authorization code for a 1-hour short-lived token + `user_id`. |
| **3. Short → Long-Lived Token (60d)** | `GET https://graph.instagram.com/access_token?grant_type=ig_exchange_token` | `client_secret = INSTAGRAM_APP_SECRET`, `access_token = <short_lived>` | Exchanges short-lived token for a 60-day long-lived token + `expires_in`. |
| **4. Long-Lived Token Refresh (60d)** | `GET https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token` | `access_token = <unexpired_long_lived>` | Refreshes an unexpired token that is at least 24 hours old for another 60 days. |
| **5. Per-Account Webhook Subscribe** | `POST https://graph.instagram.com/v27.0/{ig-user-id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks` | `access_token = <long_lived>` | Enables webhook delivery for that specific merchant's Instagram account. Verified via `GET .../subscribed_apps`. |
| **6. Send Instagram DM** | `POST https://graph.instagram.com/{api-version}/me/messages` | `Authorization: Bearer <long_lived>` | Sends text or structured DM reply to a customer's `recipient.id` (IGSID). |

### 3.2 Critical Credential Separation (DO NOT Confuse)

Meta assigns **two different App ID / App Secret pairs** inside the same Meta Developer App. Using the wrong secret causes silent signature or OAuth failures:

| Secret Name (Supabase Edge Function Secret) | Where to Find in Meta App Dashboard | Exact Usage |
| :--- | :--- | :--- |
| `INSTAGRAM_APP_ID` | **Instagram → API setup with Instagram login** | OAuth authorize URL (`client_id`) and code exchange (`client_id`) |
| `INSTAGRAM_APP_SECRET` | **Instagram → API setup with Instagram login** | Code exchange (`client_secret`) and short-to-long token exchange (`client_secret`) |
| `META_APP_SECRET` | **App Settings → Basic → App Secret** | Verifying `X-Hub-Signature-256` on incoming webhook `POST` requests |
| `WEBHOOK_VERIFY_TOKEN` | Randomly generated by SmartBiz AI, entered in Meta Webhooks settings | Validating `hub.verify_token` on Meta webhook `GET` challenge |
| `TOKEN_ENCRYPTION_KEY_V1` | Randomly generated 32-byte (256-bit) key stored exclusively in Edge Function Secrets | AES-256-GCM encryption/decryption of `public.store_tokens.access_token_encrypted` |

### 3.3 Required Permissions (Instagram Login)

- `instagram_business_basic` — Required to read account ID, username, and basic profile metadata.
- `instagram_business_manage_messages` — Required to receive DM webhooks and send DM replies via `/me/messages`.

---

## 4. Instagram OAuth Flow (Planned)

> **Status:** `PLANNED` (designed in Phase 2A.1 & 2B; not yet implemented).

```mermaid
sequenceDiagram
    participant U as Store Owner (Browser)
    participant FE as Merchant Dashboard (Planned)
    participant S as Edge Function (instagram-oauth-start)
    participant DB as Supabase PostgreSQL
    participant IG as Instagram OAuth & Graph API
    participant CB as Edge Function (instagram-oauth-callback)

    U->>FE: Clicks "Connect Instagram"
    FE->>S: POST with Supabase User JWT
    S->>DB: Verify auth.uid() -> users.store_id (role='owner')
    S->>DB: INSERT oauth_states (nonce_hash, store_id, user_id, expires_at=now()+10m)
    S-->>FE: Return signed Instagram authorize URL (www.instagram.com/oauth/authorize)
    FE->>IG: Redirect browser to Instagram Login
    U->>IG: Approves instagram_business_basic & instagram_business_manage_messages
    IG->>CB: GET redirect_uri?code=...&state=...
    CB->>CB: Verify HMAC signature on state & extract nonce
    CB->>DB: Atomic UPDATE oauth_states SET consumed_at=now() WHERE nonce_hash=... AND consumed_at IS NULL AND expires_at > now() RETURNING store_id, user_id
    CB->>IG: POST api.instagram.com/oauth/access_token (short-lived token)
    CB->>IG: GET graph.instagram.com/access_token (60-day long-lived token)
    CB->>IG: GET graph.instagram.com/me?fields=user_id,username
    CB->>IG: POST graph.instagram.com/v27.0/{ig-user-id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks
    CB->>CB: Encrypt token with AES-256-GCM (AAD = store_id)
    CB->>DB: Upsert store_tokens & update stores (instagram_account_id, ig_username, token_expires_at)
    CB-->>U: Redirect to Dashboard Settings (?ig_connected=true)
```

---

## 5. OAuth State & CSRF Replay Protection (`oauth_states`)

Because Meta redirects the browser back to the OAuth callback URL **without** a Supabase `Authorization: Bearer <JWT>` header, the callback **cannot** rely on `auth.uid()` or client-supplied `store_id` parameters.

**Planned Security Mechanism:**
1. `instagram-oauth-start` authenticates the merchant's Supabase JWT, resolves `store_id` from `public.users`, generates a 32-byte cryptographically random `nonce`, stores `SHA-256(nonce)` in `public.oauth_states` with a 10-minute TTL (`expires_at`), and returns an HMAC-signed `state` payload.
2. `instagram-oauth-callback` verifies the HMAC signature, hashes the nonce, and executes an **atomic single-use consumption** (`UPDATE public.oauth_states SET consumed_at = now() WHERE nonce_hash = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING store_id, user_id`).
3. Any replayed, expired, or forged `state` returns 0 rows and is immediately rejected.

---

## 6. Token Encryption, Storage & Proxy Architecture

> **Status:** Schema (`public.store_tokens`) `VERIFIED COMPLETE`; Edge Functions `PLANNED`.

- **Cipher:** AES-256-GCM executed inside Supabase Edge Functions via Web Crypto API.
- **Key Management:** Master key stored exclusively in Supabase Edge Function Secrets (`TOKEN_ENCRYPTION_KEY_V1`), supporting zero-downtime key rotation via version prefix (`v1:`).
- **Ciphertext Format:** `v1:<base64url_12byte_iv>:<base64url_ciphertext_plus_16byte_tag>` stored in `public.store_tokens.access_token_encrypted`.
- **Additional Authenticated Data (AAD):** `store_id` UTF-8 bytes are bound as GCM AAD so a ciphertext row cannot be copied from Store A to Store B and decrypted.
- **Zero-Token-Exposure Proxy (`instagram-send-dm`):**
  - n8n calls `POST https://shmpytsbfquctkqdtcis.supabase.co/functions/v1/instagram-send-dm` authenticated with an internal shared secret / service-role JWT, passing `{ store_id, recipient_igsid, message }`.
  - The Edge Function fetches and decrypts `store_tokens` for `store_id`, calls `POST https://graph.instagram.com/{version}/me/messages`, and returns only sanitized status (`{ ok, message_id }` or structured error code) to n8n.
  - **n8n never receives, logs, or caches plaintext Instagram tokens.**

---

## 7. Token Lifecycle: Expiration, Refresh & Revocation Handling

1. **Short-Lived Token (1 hour):** Immediately exchanged during OAuth callback; never persisted.
2. **Long-Lived Token (60 days):** Encrypted and stored in `store_tokens` with `token_expires_at` mirrored onto `public.stores.token_expires_at`.
3. **Proactive Refresh:** A daily scheduled job (`instagram-refresh-tokens`) queries `store_tokens` where `token_expires_at < now() + interval '14 days'` (and token age `>= 24 hours`), calls `refresh_access_token`, re-encrypts the new token, and updates both `store_tokens.token_expires_at` and `stores.token_expires_at`.
4. **Revoked or Expired Token Handling (`OAuthException code: 190`):**
   - If `instagram-send-dm` or `instagram-refresh-tokens` receives Meta error `code: 190` (token expired, password changed, or merchant revoked app permissions):
     1. Delete the dead row from `public.store_tokens` and clear `stores.token_expires_at = NULL`.
     2. Insert a merchant notification in `public.notifications` with `type = 'token_expiring'` (payload explaining reconnection is required).
     3. **DO NOT set `stores.ai_enabled = false`.**
   - **Architectural Reasoning:** `stores.ai_enabled` represents the merchant's explicit preference for AI automation. Silently disabling it on token revocation would break the store's AI even after the merchant reconnects Instagram. Connection health is derived from whether a valid, unexpired token exists.

---

## 8. Per-Account Webhook Subscription & Verification

- **App-Level Webhook Configuration (One-Time in Meta Dashboard):** Configure callback URL, `WEBHOOK_VERIFY_TOKEN`, and subscribe to `messages` and `messaging_postbacks` on the Instagram webhook object.
- **Per-Account Subscription (Automated in OAuth Callback):** Each merchant account must be explicitly subscribed via:
  `POST https://graph.instagram.com/v27.0/{ig-user-id}/subscribed_apps?subscribed_fields=messages,messaging_postbacks`
- **Webhook Verification (`GET`):** Validate `hub.mode === 'subscribe'` and constant-time compare `hub.verify_token` against `WEBHOOK_VERIFY_TOKEN`, returning `hub.challenge` as plain text.
- **Webhook Signature Verification (`POST`):** Compute `HMAC-SHA256(raw_request_body, META_APP_SECRET)` and constant-time compare against the `sha256=` hex digest in `X-Hub-Signature-256`. Reject mismatches with HTTP `401`.

---

## 9. Instagram Messaging Windows & Policy Rules

| Messaging Window | Duration | Who Can Send? | Notes |
| :--- | :--- | :--- | :--- |
| **Standard Organic DM Window** | **24 hours** from customer's last message | AI Agent & Human Merchant | Primary window for SmartBiz AI sales conversations. |
| **Click-to-Instagram Direct Ads** | Up to **7 days** (per Meta ad-referral window) | AI Agent & Human Merchant | Applies when customer initiates DM from an eligible Meta ad. |
| **`HUMAN_AGENT` Message Tag** | **7 days** from customer's last message | **Human Merchant ONLY** | Meta strictly prohibits automated/AI replies using the `HUMAN_AGENT` tag. Must only be used by human dashboard replies after handoff. |

---

## 10. Meta Production Readiness & App Review Requirements

Before onboarding external merchants beyond app testers:

1. **Meta App Type:** Business app with the **Instagram** product configured for **API setup with Instagram login**.
2. **Access Levels:**
   - **Standard Access** (Development / unreviewed): Works only for accounts assigned as App Admins, Developers, or Testers in the Meta App Dashboard.
   - **Advanced Access** (Production): Required for any external store owner to connect their Instagram account.
3. **App Review:** Must submit screencasts and test instructions for `instagram_business_basic` and `instagram_business_manage_messages` demonstrating merchant onboarding, inbound DM receipt, and outbound reply behavior.
4. **Business Verification:** Meta Business Portfolio verification is required to obtain Advanced Access and publish the app to **Live Mode**.
5. **Compliance URLs:** Live Mode requires publicly hosted **Privacy Policy URL**, **Terms of Service URL**, and a **Data Deletion Callback / Instructions URL**.
6. **Redirect URI Registration:** The exact OAuth callback URI (e.g., `https://<production-domain>/api/instagram/callback` or Supabase Edge Function URL) must be whitelisted in Meta's Instagram Login OAuth Redirect URIs.
