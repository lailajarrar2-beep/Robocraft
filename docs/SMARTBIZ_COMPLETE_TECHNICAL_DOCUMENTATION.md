# SmartBiz AI — Complete Technical Documentation

**Document Role:** Master Technical Reference & Project Handover Guide  
**Repository:** `https://github.com/lailajarrar2-beep/Robocraft.git` (Branch: `main`, HEAD: `b04c410`)  
**Confirmed Production Supabase Project Ref:** `shmpytsbfquctkqdtcis` (`https://shmpytsbfquctkqdtcis.supabase.co`)  
**Live n8n Cloud Instance:** `https://small-business-hub.app.n8n.cloud`  
**Last Live Verification Date:** `2026-11-28`

> [!IMPORTANT]
> **Critical Orientation for New Developers & AI Assistants:**
> 1. **Always verify the Supabase Project Ref is `shmpytsbfquctkqdtcis`.** Do **not** inspect or modify `zdfejryoflsxrajmrumw` (an unrelated project on a separate account).
> 2. **Distinguish live reality from planned architecture.** As of `2026-11-28`, the **Supabase database schema** is live and verified, while **n8n still runs legacy n8n Data Table workflows** with **0 Supabase integration**, **0 Edge Functions are deployed**, and **no frontend codebase exists in this repository**.
> 3. **Never commit or print secrets** (tokens, API keys, webhook verify tokens, service-role keys, or encryption keys).

---

## Documentation Suite Index

This master document serves as the hub for the complete SmartBiz AI technical documentation:

| Document | Scope |
| :--- | :--- |
| **[DATABASE_DOCUMENTATION.md](./DATABASE_DOCUMENTATION.md)** | Complete verified reference for `shmpytsbfquctkqdtcis`: all 15 `public` tables, verified ER diagram, RLS policies, Security Advisors, all 6 functions (`place_order_atomic`, etc.), 10 triggers, private `product-images` Storage bucket, and all 5 migrations. |
| **[N8N_ARCHITECTURE.md](./N8N_ARCHITECTURE.md)** | Audit of all 4 live n8n workflows (`rMrAnAjRY91TE9oi`, `ZdDcK7rMnjv4cDc7`, `REYggVyflTpTm9Gi`, `YIVYpuWY6cpm8929`), 6 legacy Data Tables, known production-blocking bugs, historical drift vs. `modified/*.json`, and target Supabase-backed n8n flow diagrams. |
| **[INSTAGRAM_INTEGRATION.md](./INSTAGRAM_INTEGRATION.md)** | Multi-tenant **Instagram API with Instagram Login** architecture (Phase 2A/2A.1/2B): verified Meta URLs, `INSTAGRAM_APP_SECRET` vs. `META_APP_SECRET` separation, `oauth_states` replay protection, AES-256-GCM encryption, `instagram-send-dm` proxy, `code: 190` revocation handling, messaging windows, and App Review requirements. |
| **[SECURITY_DOCUMENTATION.md](./SECURITY_DOCUMENTATION.md)** | Multi-tenant RLS isolation, `service_role` boundaries, token encryption, `X-Hub-Signature-256` verification, SQL injection & race-condition controls, idempotency, transient-only customer image privacy, and prioritized risk register. |
| **[DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md)** | Dependency-ordered 8-milestone execution plan (M1–M8) from DB hardening and Edge Functions through n8n migration, Merchant Dashboard MVP, and Meta App Review launch. |

---

## 1. Project Overview

### 1.1 Product Vision & Target Users
**SmartBiz AI** is a multi-tenant SaaS platform designed for **solo and small-to-medium Instagram store owners** (no complex employee/staff-management UI required). It connects each merchant's Instagram Professional (Business or Creator) account to an automated **AI Sales Agent** that:
- Responds to customer Instagram Direct Messages (DMs) 24/7 using the store's live product catalog and persistent conversation history.
- Matches customer-sent product photos transiently in memory without storing customer images.
- Places multi-item orders atomically with server-side authoritative pricing and stock deduction, always starting in `pending` status for merchant approval.
- Seamlessly escalates complex requests or complaints to the merchant (`mode = 'human'`).
- Generates per-store daily performance reports and AI Business Advisor insights.

### 1.2 Scope Boundaries (V1 Production Target)
- **Supported Messaging Channel:** **Instagram DMs ONLY** via **Instagram API with Instagram Login** (no Facebook Page linkage required).
- **Explicitly Out of Scope / Historical Legacy:** WhatsApp, Telegram customer bots, Telegram merchant alert bots, and voice-note transcription are **historical prototype artifacts** from the earlier single-store MVP (`ecommerce-system-documentation.md`, `2026-09-30`) and are being retired.

### 1.3 Technology Stack (Verified Status as of `2026-11-28`)

| Layer | Technology | Verified Status |
| :--- | :--- | :--- |
| **Database & Auth** | Supabase (PostgreSQL 17, Auth, RLS, Storage) — Project `shmpytsbfquctkqdtcis` | `VERIFIED COMPLETE` (15 tables, 6 functions, 1 private bucket, 5 migrations) |
| **Serverless Security / API Proxy** | Supabase Edge Functions (Deno / TypeScript) | `PLANNED` (`0` functions currently deployed) |
| **Workflow & AI Orchestration** | n8n Cloud (`https://small-business-hub.app.n8n.cloud`) | `PARTIALLY IMPLEMENTED` (4 active legacy workflows on n8n Data Tables; `0` Supabase integration) |
| **Messaging API** | Meta Instagram API with Instagram Login | `PLANNED` (designed & verified vs. Meta docs; live n8n still uses 1 hardcoded FB-linked test account) |
| **Merchant Web Frontend** | Web Dashboard (planned; external UI prototypes/Stitch/AI Studio not in this repo) | `PLANNED` (`UNKNOWN / NEEDS INVESTIGATION` outside this Git repo) |

---

## 2. Overall System Architecture

> The diagram below shows the complete **SmartBiz AI** architecture, explicitly distinguishing **VERIFIED LIVE** components from **PLANNED** and **LEGACY PROTOTYPE** components.

```mermaid
flowchart TB
    subgraph External["External Channels and Users"]
        CUST["Instagram Customers (DMs)"]
        OWNER["Store Owners (Browser)"]
    end

    subgraph Meta["Meta Platform"]
        IG_AUTH["Instagram Login OAuth (www.instagram.com) [PLANNED]"]
        IG_API["Instagram Graph API (graph.instagram.com) [PLANNED]"]
        META_WH["Meta Webhooks (messages, postbacks)"]
    end

    subgraph Frontend["Merchant Web App [PLANNED - Not in Repo]"]
        UI["Merchant Dashboard (Auth, Products, Orders, Inbox, Settings)"]
    end

    subgraph Supabase["Supabase Production (shmpytsbfquctkqdtcis)"]
        AUTH["Supabase Auth (JWT) [VERIFIED LIVE]"]
        DB["PostgreSQL 17: 15 RLS Tables + place_order_atomic [VERIFIED LIVE]"]
        STORAGE["Private Storage: product-images [VERIFIED LIVE]"]
        EF_OAUTH["Edge Functions: oauth-start / oauth-callback / refresh [PLANNED]"]
        EF_PROXY["Edge Function Proxy: instagram-send-dm (AES-256-GCM) [PLANNED]"]
        EF_WH["Edge Function: webhook-ingest (X-Hub-Signature-256) [PLANNED]"]
    end

    subgraph Automation["n8n Cloud (small-business-hub.app.n8n.cloud)"]
        N8N_TARGET["Target Workflows: DM Agent, Daily Reports, AI Advisor [PLANNED]"]
        N8N_LEGACY["Legacy Active Workflows: 104-node Data-Table Prototype [LIVE LEGACY]"]
    end

    OWNER --> UI
    UI --> AUTH
    UI -->|"RLS-Scoped Queries"| DB
    UI -->|"Signed URLs / Uploads"| STORAGE
    UI -->|"Connect Instagram"| EF_OAUTH
    EF_OAUTH <--> IG_AUTH
    EF_OAUTH -->|"Encrypted store_tokens"| DB

    CUST <--> IG_API
    CUST --> META_WH
    META_WH -->|"Target Path [PLANNED]"| EF_WH
    EF_WH --> N8N_TARGET
    N8N_TARGET <-->|"service_role REST & RPC"| DB
    N8N_TARGET -->|"Send Reply (No Token)"| EF_PROXY
    EF_PROXY -->|"Decrypt store_tokens"| DB
    EF_PROXY --> IG_API

    META_WH -.->|"Current Live Prototype (Single Store, No Sig Check)"| N8N_LEGACY
```

---

## 3. Executive Summaries of Supporting Documentation

### 3.1 Database (`shmpytsbfquctkqdtcis`)
All 15 `public` tables (`stores`, `store_tokens`, `users`, `products`, `product_images`, `customers`, `conversations`, `messages`, `orders`, `order_items`, `store_order_counters`, `notifications`, `daily_reports`, `customer_locks`, `processed_webhook_events`) are live with RLS enabled and composite `(entity_id, store_id)` foreign keys. Atomic multi-item ordering (`place_order_atomic`) and private image storage (`product-images`, 5 MiB, jpeg/png/webp, 4 RLS policies) are deployed and recorded in `schema_migrations`. See [DATABASE_DOCUMENTATION.md](./DATABASE_DOCUMENTATION.md).

### 3.2 n8n Automation
Live n8n Cloud runs 4 active workflows backed by 6 legacy n8n Data Tables, hardcoded Telegram merchant alerts (`7994117047`), volatile RAM chat memory, and 1 hardcoded Instagram account (`store_1`). Local files in `modified/*.json` are stale snapshots (`2026-11-19`, 90 nodes vs. 104 live). Rebuilding modular Supabase-backed workflows is scheduled in Milestones 4, 5, and 7. See [N8N_ARCHITECTURE.md](./N8N_ARCHITECTURE.md).

### 3.3 Instagram Integration
Multi-tenant **Instagram API with Instagram Login** is fully specified: `www.instagram.com/oauth/authorize`, `api.instagram.com/oauth/access_token`, `graph.instagram.com/access_token`, `graph.instagram.com/refresh_access_token`, `graph.instagram.com/v27.0/{ig-user-id}/subscribed_apps`, and `graph.instagram.com/{version}/me/messages`. Tokens will be encrypted with AES-256-GCM inside Edge Functions (`store_id` AAD) and never exposed to n8n. Revocation (`code: 190`) deletes the dead token and notifies the merchant without disabling `stores.ai_enabled`. See [INSTAGRAM_INTEGRATION.md](./INSTAGRAM_INTEGRATION.md).

### 3.4 Security Posture
Database multi-tenant isolation is strong (`VERIFIED COMPLETE`). The highest active risks exist in the legacy live n8n prototype (missing `X-Hub-Signature-256`, hardcoded verify token, single-tenant routing, customer image URL leak to Telegram, cross-tenant Data Table reads in daily report). See [SECURITY_DOCUMENTATION.md](./SECURITY_DOCUMENTATION.md).

---

## 4. Comprehensive Current Project Status Table (`2026-11-28`)

| # | Area / Component | Status | Verified Evidence & Notes |
| :--- | :--- | :--- | :--- |
| 1 | **Supabase Production Database Schema (15 Tables)** | `VERIFIED COMPLETE` | All 15 tables verified live on `shmpytsbfquctkqdtcis` with composite FKs, constraints, and `set_updated_at` triggers. |
| 2 | **Row Level Security (RLS) & Tenant Isolation** | `VERIFIED COMPLETE` | All 15 tables have `rls_enabled = true`; `get_my_store_id()` active; 4 internal tables default-deny (0 policies). |
| 3 | **Database Migrations & Git Sync** | `PARTIALLY IMPLEMENTED` | All 5 migrations recorded in `schema_migrations`; latest 2 SQL files committed (`b04c410`), while first 3 baseline migrations are not yet pulled into `supabase/migrations/`. |
| 4 | **Atomic Order Placement (`place_order_atomic`)** | `IMPLEMENTED — NEEDS TESTING` | Live in DB (`SECURITY INVOKER`, `service_role`-only, single-session rollback verified). Multi-session parallel concurrency & live HTTP PostgREST tests still needed. |
| 5 | **Stock Alert Reset Trigger (`trg_products_reset_stock_alerts`)** | `VERIFIED COMPLETE` | Live on `public.products` (`BEFORE UPDATE OF stock_quantity`). |
| 6 | **Private Product Images Storage (`product-images`)** | `VERIFIED COMPLETE` | Live private bucket (5 MiB, jpeg/png/webp) + 4 store-owner RLS policies on `storage.objects` verified (`20261124162845`). |
| 7 | **Supabase Security Advisors** | `VERIFIED COMPLETE` | 0 ERRORs; 4 intentional INFO (`rls_enabled_no_policy` on internal tables); 1 minor WARN (`rls_auto_enable` execute grant) queued for M1. |
| 8 | **Supabase Edge Functions** | `PLANNED` | `0` functions deployed (`list_edge_functions = []`). OAuth, encryption, DM proxy, and refresh functions designed in Phase 2A/2B. |
| 9 | **Supabase Realtime Publication** | `PLANNED` | `0` `public` tables currently published in `supabase_realtime`. |
| 10 | **OAuth State Replay Table (`oauth_states`)** | `PLANNED` | Designed in Phase 2A.1/2B; migration not yet created. |
| 11 | **Instagram OAuth & Multi-Tenant Token Lifecycle** | `PLANNED` | Architecture finalized against Meta docs; not yet implemented. Live n8n uses 1 static credential (`qw89HsOxWdKiadEt`). |
| 12 | **Meta Developer App Configuration & App Review** | `UNKNOWN / NEEDS INVESTIGATION` | Cannot be inspected via MCP/CLI; must be verified manually in Meta for Developers Dashboard. |
| 13 | **Webhook Signature Verification (`X-Hub-Signature-256`)** | `PLANNED` | Missing on live n8n webhook (`rMrAnAjRY91TE9oi`); hardcoded verify token currently in IF node. |
| 14 | **n8n Instagram DM Workflow (Supabase-Backed)** | `PARTIALLY IMPLEMENTED` | Live 104-node workflow (`rMrAnAjRY91TE9oi`) is active on legacy n8n Data Tables + single hardcoded `store_1` + RAM memory. Zero Supabase nodes. |
| 15 | **Persistent Conversation Memory (`messages`)** | `PARTIALLY IMPLEMENTED` | DB tables (`conversations`, `messages`) are `VERIFIED COMPLETE`; n8n still uses volatile `memoryBufferWindow`. |
| 16 | **Transient Customer Image Matching** | `PARTIALLY IMPLEMENTED` | Legacy workflow leaks unmatched customer `media_url` to Telegram; privacy-safe transient-only matching is `PLANNED`. |
| 17 | **Daily Store Reports (`daily_reports`)** | `PARTIALLY IMPLEMENTED` | DB table `VERIFIED COMPLETE`; live n8n workflow (`ZdDcK7rMnjv4cDc7`) reads legacy Data Tables without `store_id` filter and sends to Telegram. |
| 18 | **AI Business Advisor & Global Error Handler** | `PLANNED` | Neither workflow exists yet in live n8n Cloud. |
| 19 | **Merchant Web Dashboard (Frontend)** | `PLANNED` | No frontend application code exists in this Git repository (`UNKNOWN / NEEDS INVESTIGATION` if any external Stitch/AI Studio prototype exists). |

---

## 5. Handover Rules for Future Developers & AI Assistants

1. **Source of Truth Hierarchy:** Live Supabase (`shmpytsbfquctkqdtcis`) > Committed SQL migrations (`supabase/migrations/`) > Live n8n Cloud (`small-business-hub.app.n8n.cloud`) > This `docs/` suite. Treat `ecommerce-system-documentation.md` (`2026-09-30`) and `modified/*.json` (`2026-11-19`) strictly as **historical archives**.
2. **Never Trust AI-Supplied Prices or Client-Supplied `store_id`:** Always resolve `store_id` from `public.users` (for authenticated users) or `stores.instagram_account_id` (for webhooks), and always create orders exclusively through `public.place_order_atomic(...)`.
3. **Never Pass Plaintext Instagram Tokens to n8n:** All Instagram API calls using merchant tokens must stay inside Supabase Edge Functions.
4. **Never Flip `stores.ai_enabled` on Token Revocation:** Handle `code: 190` by deleting the invalid `store_tokens` row and inserting a `notifications(type='token_expiring')` alert.
5. **Follow the Roadmap Order:** Execute [DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md) sequentially (M1 → M8) so security primitives (`oauth_states`, AES-256-GCM Edge Functions, `X-Hub-Signature-256`) are live before multi-tenant traffic is enabled.
