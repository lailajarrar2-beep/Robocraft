# Dokkan AI (دكّان AI) — n8n Automation Architecture

**Document Role:** Technical Reference — Production Supabase-Backed n8n Workflows  
**Exported Sanitized Workflows:** `n8n/instagram-sales-bot.json`, `n8n/matjari-advisor-workflow.json`, `n8n/order-email-notification.json`  
**Last Live Verification Date:** `2026-12-11`  
**Back to Hub:** [SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md](./SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md)

> [!NOTE]
> **Production Migration Completed (`2026-12-11`):**
> The legacy `2026-11-28` n8n Data Table / Telegram prototype audited in Sections 1–3 below has been **fully retired and removed**. Production now runs modular, Supabase-backed workflows (exported with sanitized `REPLACE_WITH_YOUR_*` placeholders in `n8n/`):
> 1. **`n8n/instagram-sales-bot.json`** (`ACTIVE`) — Multi-tenant Instagram DM AI Sales Assistant backed by Supabase RPCs (`ingest_dm_and_load_context`, `get_recent_conversation_messages`, `place_order_atomic`, `finalize_dm_reply`), 2s debounce, vision matching, `instagram-send-dm` Edge Function proxy, and `send-web-push` alerts.
> 2. **`n8n/matjari-advisor-workflow.json`** (`ACTIVE`) — AI Financial & Marketing Advisor (CFO/CMO) protected by `x-matjari-secret`, powered by `get_store_financial_snapshot`, generating 3 daily action cards and Bento-structured chat answers with gated web search.
> 3. **`n8n/order-email-notification.json`** (`OPTIONAL / INACTIVE`) — Optional RTL Arabic order email alert workflow template.
>
> Sections 1–3 below are retained strictly as historical migration context documenting the bugs eliminated during the migration.

---

## Table of Contents

1. [Live n8n Inventory (Verified `2026-11-28`)](#1-live-n8n-inventory-verified-2026-11-28)
2. [Historical vs. Live vs. Target State Comparison](#2-historical-vs-live-vs-target-state-comparison)
3. [Known Critical Bugs in Live Workflows](#3-known-critical-bugs-in-live-workflows)
4. [Target n8n Architecture (Supabase-Backed Multi-Tenant)](#4-target-n8n-architecture-supabase-backed-multi-tenant)
5. [Instagram Message Processing Flow (Planned)](#5-instagram-message-processing-flow-planned)
6. [AI Sales Agent Flow & Tool Contract (Planned)](#6-ai-sales-agent-flow--tool-contract-planned)
7. [Order Lifecycle Flow (Planned)](#7-order-lifecycle-flow-planned)
8. [Persistent Conversation Memory Flow (Planned)](#8-persistent-conversation-memory-flow-planned)
9. [n8n-to-Supabase & Edge Function Integration Flow (Planned)](#9-n8n-to-supabase--edge-function-integration-flow-planned)
10. [Planned Supporting Workflows (Daily Reports, AI Advisor, Error Handler, Token Refresh)](#10-planned-supporting-workflows-daily-reports-ai-advisor-error-handler-token-refresh)

---

## 1. Live n8n Inventory (Verified `2026-11-28`)

### 1.1 Active Workflows on `https://small-business-hub.app.n8n.cloud`

| Workflow Name | Workflow ID | Active | Nodes | Triggers | Last Updated | Status Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `Soft-Selling Digital Sales Assistant (WhatsApp MVP)` | `rMrAnAjRY91TE9oi` | `true` | 104 | 5 | `2026-11-21` | `PARTIALLY IMPLEMENTED` (Legacy single-tenant prototype; zero Supabase nodes) |
| `التقرير الصباحي للتاجر` (Merchant Morning Report) | `ZdDcK7rMnjv4cDc7` | `true` | 6 | 1 | Live | `PARTIALLY IMPLEMENTED` (Reads n8n Data Tables with no `store_id` filter; sends to hardcoded Telegram chat) |
| `تنبيه التاجر على الطلبات` (New Order Merchant Alert) | `REYggVyflTpTm9Gi` | `true` | 2 | Sub-workflow | Live | `PARTIALLY IMPLEMENTED` (Hardcoded Telegram `chatId: "<REDACTED>"`; to be replaced by Supabase `notifications`) |
| `تنبيه التاجر لحالة الطلب` (Order Status Alert) | `YIVYpuWY6cpm8929` | `true` | 2 | Sub-workflow | Live | `PARTIALLY IMPLEMENTED` (Hardcoded Telegram `chatId: "<REDACTED>"`; to be replaced by Supabase `notifications`) |

### 1.2 Live n8n Credentials (Metadata Only — Zero Secrets)

| Credential Name | Credential Type | Credential ID | Usage & Notes |
| :--- | :--- | :--- | :--- |
| `Instagram Messaging API (gecko.10507751)` | `httpBearerAuth` | `<REDACTED>` | Single hardcoded test IG account (`17841462298740920`, FB Page `1501903922997183`). Must be retired in favor of the Edge Function Proxy. |
| `Telegram account` | `telegramApi` | `<REDACTED>` | Legacy merchant notifications & Telegram test channel. Out of scope for Instagram-only V1. |
| `WhatsApp OAuth account` | `whatsAppOAuth2Api` | Registered | Legacy MVP artifact. Out of scope for V1. |
| `WhatsApp account` | `whatsAppApi` | Registered | Legacy MVP artifact. Out of scope for V1. |
| `Unnamed credential` | `whatsAppTriggerApi` | Registered | Legacy MVP artifact. Out of scope for V1. |
| n8n Gateway AI Credits | `openAiApi` | Managed by n8n Cloud | Used by AI Agent nodes. |

### 1.3 Live n8n Data Tables (Legacy Storage — To Be Retired)

All 6 tables currently store prototype data inside n8n instead of Supabase:

| n8n Data Table | Legacy Purpose | Target Supabase Replacement |
| :--- | :--- | :--- |
| `stores` | Store config (`store_key = "store_1"`) | `public.stores` |
| `منتجات_المتجر` | Product catalog | `public.products` |
| `صور_المنتجات` | Product image URLs | `public.product_images` + private Storage bucket `product-images` |
| `زبائن_المتجر` | Customer CRM | `public.customers` |
| `طلبات_المتجر` | Orders | `public.orders` + `public.order_items` + `place_order_atomic()` |
| `soft_sell_locks` | Customer concurrency locks | `public.customer_locks` |

---

## 2. Historical vs. Live vs. Target State Comparison

| Artifact / Layer | `ecommerce-system-documentation.md` (`2026-09-30`) | Local `modified/*.json` (`2026-11-19`) | Live n8n Cloud (`2026-11-28`) | Target SmartBiz AI Architecture |
| :--- | :--- | :--- | :--- | :--- |
| **Channels** | WhatsApp + Telegram | Telegram + WhatsApp placeholders (`0` IG nodes) | Instagram webhook + Telegram + WhatsApp placeholders | **Instagram DMs ONLY** (V1) |
| **Main Workflow Size** | Historical doc | 90 nodes (`active: false`) | 104 nodes (`active: true`) | Modular Supabase-backed workflows |
| **Database** | n8n Data Tables | n8n Data Tables | n8n Data Tables | **Supabase PostgreSQL (`shmpytsbfquctkqdtcis`)** |
| **Tenancy** | Single store | Single store (`store_1`) | Single store (`store_1` hardcoded) | Multi-tenant SaaS (`stores.instagram_account_id` lookup) |
| **Chat Memory** | In-memory buffer | `memoryBufferWindow` (RAM) | `memoryBufferWindow` (RAM) | Persistent `public.messages` + `public.conversations` |
| **Merchant Alerts** | Telegram bot | Telegram sub-workflows | Telegram sub-workflows (`<REDACTED>`) | Supabase `public.notifications` + Dashboard UI |
| **IG Token Handling** | N/A | N/A | Static Bearer credential in n8n | Encrypted in `store_tokens`; sent via Edge Function Proxy |

---

## 3. Known Critical Bugs in Live Workflows

Direct inspection of the live workflows identified the following defects that **must not be carried forward** into the production Supabase-backed workflows:

### Main Workflow (`rMrAnAjRY91TE9oi`)
1. **Single-Tenant Hardcoding:** All incoming Instagram DMs route through `تعيين متجر تلغرام الافتراضي` (`store_key = "store_1"`), ignoring `entry[].id` tenant routing.
2. **Missing Webhook Signature Verification:** Does not verify `X-Hub-Signature-256` against `META_APP_SECRET`. Anyone who discovers the webhook URL can forge DMs.
3. **Hardcoded Verify Token:** The Meta webhook GET challenge verify token is stored inline as a plaintext literal inside the IF node (`تحقق رمز إنستغرام`) instead of an environment secret.
4. **Late `200 OK` Response:** Meta requires webhook `POST` acknowledgment within 20 seconds (best practice `< 5s`) to prevent retries; running the full AI pipeline before responding risks timeouts and duplicate deliveries.
5. **Volatile RAM Memory (`memoryBufferWindow`):** Conversation history is lost on n8n restarts and cannot be viewed by merchants in a dashboard.
6. **Unsafe Order Placement:** Confirms orders to customers *before* atomic stock deduction; supports only single-item orders; trusts AI-computed prices; does not enforce `pending` merchant approval.
7. **Lock Leakage:** `soft_sell_locks` rows are not reliably released on error paths or merchant-command branches.
8. **Customer Image Privacy Leak:** Unmatched customer images forward `media_url` to Telegram instead of discarding the image immediately after transient vision matching.
9. **UUID Incompatibility:** Legacy code uses `Number(store_id)`, which evaluates to `NaN` when migrated to Supabase `uuid` primary keys.
10. **Scope Creep & Model Config:** Retains out-of-scope voice-note transcription and WhatsApp placeholder nodes; `OpenAI Chat Model` references an unverified model string (`gpt-6-luna`) with empty options; inconsistent hardcoded merchant IDs (`<REDACTED>` vs. `<REDACTED>`).

### Daily Report Workflow (`ZdDcK7rMnjv4cDc7`)
1. **Cross-Tenant Data Mixing:** Queries 3 n8n Data Tables with **no `store_id` filter**.
2. **Schedule/Filter Mismatch:** Node is named `"Every Day at 10 PM"` but configured with `triggerAtHour: 7` while filtering `isToday` from `00:00`, producing nearly empty reports.
3. **Hardcoded Delivery Target:** Sends directly to Telegram chat `<REDACTED>` instead of writing per-store records to `public.daily_reports`.

---

## 4. Target n8n Architecture (Supabase-Backed Multi-Tenant)

> **Status:** `PLANNED` (not yet implemented in live n8n).

In the target architecture, n8n acts strictly as the **stateless automation and AI orchestration engine**:
- **Supabase PostgreSQL** is the single source of truth for stores, products, customers, conversations, messages, orders, locks, deduplication, notifications, and daily reports.
- **Supabase Edge Functions** own all Instagram OAuth credentials, token encryption/decryption, and outbound Instagram Graph API calls (`instagram-send-dm`).
- **n8n NEVER stores or receives plaintext Instagram access tokens.**

---

## 5. Instagram Message Processing Flow (Planned)

> **Status:** `PLANNED`

```mermaid
flowchart TD
    A["Meta Webhook POST (Instagram DM)"] --> B["Verify X-Hub-Signature-256 (Raw Body + META_APP_SECRET)"]
    B -->|Invalid| C["Return 401 Unauthorized and Drop"]
    B -->|Valid| D["Return 200 OK Immediately"]
    D --> E["Filter Echoes, Delivery Receipts, Unsupported Events"]
    E --> F["Insert event_id into public.processed_webhook_events"]
    F -->|Duplicate PK Conflict| G["Stop (Idempotent Ignore)"]
    F -->|New Event| H["Lookup Store by stores.instagram_account_id"]
    H -->|Not Found or Inactive| I["Log Warning and Stop"]
    H -->|Found| J["Upsert Customer and Open Conversation"]
    J --> K["Insert Customer Message into public.messages"]
    K --> L{"stores.ai_enabled AND conversation.mode == ai?"}
    L -->|No| M["Stop (Human Mode or AI Disabled)"]
    L -->|Yes| N["Acquire public.customer_locks with TTL"]
    N -->|Locked| O["Stop or Defer Rapid Burst"]
    N -->|Acquired| P["Run AI Sales Agent (Text or Transient Image Match)"]
    P --> Q["Persist AI Reply in public.messages"]
    Q --> R["Call Edge Function Proxy: instagram-send-dm"]
    R --> S["Release public.customer_locks (Always via Try/Finally)"]
```

---

## 6. AI Sales Agent Flow & Tool Contract (Planned)

> **Status:** `PLANNED`

```mermaid
flowchart TD
    A["Load Last N Messages from public.messages"] --> B["Load Store Settings and Active Catalog Summary"]
    B --> C{"Inbound Message Type?"}
    C -->|Image| D["Transient Vision Match in Memory (Never Store Customer Image)"]
    D -->|Match Found| E["Inject Matched Product Context"]
    D -->|No Match| F["Trigger Human Handoff Tool"]
    C -->|Text| G["AI Sales Agent Reasoning"]
    E --> G
    G --> H{"Tool Call Needed?"}
    H -->|Search Products| I["Query public.products (store_id, is_active=true)"]
    H -->|Place Order| J["Call Supabase RPC: place_order_atomic(...)"]
    H -->|Escalate to Human| K["Update conversations.mode='human' + Insert notifications(type='handoff')"]
    H -->|Direct Reply| L["Generate Natural Language Reply"]
    I --> G
    J --> L
    K --> L
    F --> K
    L --> M["Return Final Reply to Outbound Proxy"]
```

### Mandatory AI Agent Guardrails
- **Pricing Authority:** The AI can quote prices from `public.products`, but `place_order_atomic` recalculates all line prices and totals directly from PostgreSQL.
- **Order Confirmation Language:** Because every order starts in `status = 'pending'`, the AI must inform the customer that their order has been **received and is awaiting merchant confirmation** — never claim it is already confirmed or shipped.
- **Customer Image Privacy:** Customer-sent images must be analyzed in memory (or via transient signed fetch) and discarded immediately. They must **never** be uploaded to Supabase Storage, saved in `messages.body` as raw URLs, or forwarded to external channels.
- **No Voice Notes in V1:** Audio/voice messages should receive a polite prompt asking the customer to type their request (or escalate to human) rather than running legacy transcription pipelines.

---

## 7. Order Lifecycle Flow (Planned)

> **Status:** Database RPC `VERIFIED COMPLETE` (needs concurrency/HTTP tests); n8n & Dashboard UI `PLANNED`.

```mermaid
stateDiagram-v2
    [*] --> pending : place_order_atomic() deducts stock & creates new_order notification
    pending --> confirmed : Merchant approves in Dashboard
    pending --> cancelled : Merchant rejects (future RPC restores stock)
    confirmed --> shipped : Merchant marks shipped
    shipped --> delivered : Merchant marks delivered
    confirmed --> cancelled : Merchant cancels (future RPC restores stock)
    delivered --> [*]
    cancelled --> [*]
```

---

## 8. Persistent Conversation Memory Flow (Planned)

> **Status:** Database tables (`conversations`, `messages`) `VERIFIED COMPLETE`; n8n memory adapter `PLANNED`.

```mermaid
sequenceDiagram
    participant C as Instagram Customer
    participant W as n8n Webhook Workflow
    participant DB as Supabase PostgreSQL
    participant AI as AI Sales Agent
    participant P as Edge Function (instagram-send-dm)

    C->>W: Sends DM (mid, sender_igsid, text)
    W->>DB: Upsert customers & open conversation
    W->>DB: INSERT messages (sender='customer', external_mid=mid)
    W->>DB: SELECT last 15 messages ORDER BY created_at DESC
    DB-->>W: Ordered conversation history
    W->>AI: System prompt + catalog + history + new message
    AI-->>W: Assistant reply (+ optional tool calls)
    W->>DB: INSERT messages (sender='ai', body=reply)
    W->>DB: UPDATE conversations SET last_message_at = now()
    W->>P: POST { store_id, recipient_igsid, text }
    P->>C: Graph API /me/messages
```

---

## 9. n8n-to-Supabase & Edge Function Integration Flow (Planned)

> **Status:** `PLANNED`

```mermaid
flowchart LR
    subgraph n8n["n8n Cloud Workflows"]
        W1["Instagram DM Orchestrator"]
        W2["Daily Report Scheduler"]
        W3["AI Business Advisor"]
        W4["Global Error Handler"]
    end

    subgraph Supabase["Supabase Production (shmpytsbfquctkqdtcis)"]
        REST["PostgREST API (service_role)"]
        RPC["RPC: place_order_atomic"]
        EF["Edge Function: instagram-send-dm"]
        DB["PostgreSQL 17 (15 RLS Tables)"]
    end

    subgraph Meta["Meta Instagram Graph API"]
        IG["graph.instagram.com/me/messages"]
    end

    W1 -->|"Read/Write CRM, Memory, Locks"| REST
    W1 -->|"Atomic Order Creation"| RPC
    W1 -->|"Send Reply (No Plaintext Token)"| EF
    W2 -->|"Aggregate & Upsert daily_reports"| REST
    W3 -->|"Read Orders, Products, Reports"| REST
    REST --> DB
    RPC --> DB
    EF -->|"Decrypt store_tokens via AES-256-GCM"| DB
    EF -->|"Bearer Access Token"| IG
```

---

## 10. Planned Supporting Workflows (Daily Reports, AI Advisor, Error Handler, Token Refresh)

| Workflow | Current Status | Planned Architecture |
| :--- | :--- | :--- |
| **Daily Store Reports** | `PARTIALLY IMPLEMENTED` (legacy `ZdDcK7rMnjv4cDc7` uses Data Tables + Telegram) | Scheduled nightly per store timezone (or UTC batch), iterates active `public.stores`, queries that store's `orders`, `conversations`, `customers`, and low-stock `products`, and upserts `public.daily_reports(store_id, report_date, summary)`. |
| **AI Business Advisor** | `PLANNED` (not created) | Triggered on-demand from Merchant Dashboard (via Edge Function / webhook) or weekly schedule; analyzes `daily_reports`, `orders`, `order_items`, and `products` strictly filtered by `store_id` to provide actionable margin, stock, and conversion recommendations. |
| **Global Error Handler** | `PLANNED` (not created) | n8n `Error Trigger` workflow assigned to all production workflows; logs sanitized error metadata (workflow ID, node name, `store_id`, timestamp — never secrets or raw tokens) and releases orphaned `customer_locks` if applicable. |
| **Instagram Token Refresh Scheduler** | `PLANNED` (not created) | Scheduled daily (via Supabase `pg_cron` or n8n cron) calling Edge Function `instagram-refresh-tokens`, which refreshes long-lived tokens expiring within 14 days (age >= 24h) and emits `notifications(type='token_expiring')` on failure. |
