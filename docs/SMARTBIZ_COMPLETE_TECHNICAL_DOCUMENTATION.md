# Dokkan AI (دكّان AI) — Complete Technical Documentation

**Document Role:** Master Technical Reference & Project Architecture Guide  
**Live Merchant Dashboard:** `https://dokkan-ai-jo.web.app` (Firebase Hosting — Project `smart-biz-e48bd`)  
**Repository:** `https://github.com/lailajarrar2-beep/Robocraft.git` (Branch: `main`)  
**Production Supabase Project:** `shmpytsbfquctkqdtcis` (`https://shmpytsbfquctkqdtcis.supabase.co`)  
**Live n8n Automation:** Self-hosted n8n (exported sanitized templates in `n8n/`)  
**Last Live Verification Date:** `2026-12-11`

> [!IMPORTANT]
> **Production Verification Summary (`2026-12-11`):**
> - All core layers of **Dokkan AI (دكّان AI)** — React/TypeScript PWA Merchant Dashboard (Firebase Hosting), Supabase PostgreSQL 17 with RLS + atomic RPCs + Realtime, 5 Supabase Edge Functions, and Supabase-backed n8n workflows (Instagram DM Sales Bot + AI Financial & Marketing Advisor) — are **deployed and verified live**.
> - All demo store data (products, customers, orders, messages, and demo login) is **100% synthetic test data**.
> - Never commit or print secrets (tokens, API keys, webhook verify tokens, service-role keys, or encryption keys).

---

## Documentation Suite Index

| Document | Scope |
| :--- | :--- |
| **[README.md](../README.md)** | Arabic judge & user quick-start guide, demo credentials, 60-second end-to-end test, and local run steps. |
| **[DATABASE_DOCUMENTATION.md](./DATABASE_DOCUMENTATION.md)** | Deep PostgreSQL 17 reference for `shmpytsbfquctkqdtcis`: tables, ER diagram, RLS policies, atomic RPCs, triggers, and `product-images` Storage bucket. |
| **[N8N_ARCHITECTURE.md](./N8N_ARCHITECTURE.md)** | Live Supabase-backed n8n production workflows (`n8n/instagram-sales-bot.json`, `n8n/matjari-advisor-workflow.json`, `n8n/order-email-notification.json`) and architecture flows. |
| **[INSTAGRAM_INTEGRATION.md](./INSTAGRAM_INTEGRATION.md)** | Multi-tenant Instagram DM integration architecture, AES-256-GCM token encryption, `instagram-send-dm` Edge Function proxy, and `code: 190` revocation handling. |
| **[SECURITY_DOCUMENTATION.md](./SECURITY_DOCUMENTATION.md)** | Multi-tenant RLS isolation, `service_role` boundaries, token encryption, CORS allowlist, `X-Hub-Signature-256` verification, and atomic stock/order concurrency controls. |
| **[DEVELOPMENT_ROADMAP.md](./DEVELOPMENT_ROADMAP.md)** | Milestone execution roadmap and post-competition scaling items (Meta App Review & self-service OAuth onboarding). |

---

## 1. Project Overview

### 1.1 Product Vision & Target Users
**Dokkan AI (دكّان AI)** (internally bootstrapped as SmartBiz AI / Matjari) is a multi-tenant SaaS platform designed for **Jordanian and MENA small-to-medium Instagram store owners**. It connects each merchant's Instagram Professional account to an automated **AI Sales Agent** and **AI Business Advisor** that:
- Responds to customer Instagram Direct Messages (DMs) 24/7 in natural Jordanian Arabic using the store's live product catalog and persistent PostgreSQL conversation history.
- Matches customer-sent product photos transiently without persisting customer media URLs.
- Places single- and multi-item orders atomically via `public.place_order_atomic(...)` with server-side authoritative pricing and stock deduction, starting in `pending` status for merchant approval (`approve_order` / `cancel_order_and_restock`).
- Escalates complaints, refund requests, or complex inquiries to the merchant (`conversations.mode = 'human'`) with instant Web Push & Realtime inbox notifications.
- Generates daily CFO/CMO action cards and interactive financial/marketing advice powered by live PostgreSQL snapshots and gated web search.

### 1.2 Technology Stack (Verified Live `2026-12-11`)

| Layer | Technology | Verified Status |
| :--- | :--- | :--- |
| **Merchant Web Frontend (PWA)** | React 19 + TypeScript + Vite + Tailwind CSS + Framer Motion on Firebase Hosting (`https://dokkan-ai-jo.web.app`) | `VERIFIED LIVE` (7 protected pages + PWA + Web Push + Realtime) |
| **Database, Auth & Realtime** | Supabase (PostgreSQL 17, Auth JWT, RLS, Realtime, Storage) — `shmpytsbfquctkqdtcis` | `VERIFIED LIVE` (17+ tables, RLS on all tables, atomic order/DM/advisor RPCs) |
| **Serverless Security / API Proxy** | 5 Supabase Edge Functions (`ai-advisor`, `instagram-send-dm`, `instagram-webhook-ingest`, `send-web-push`, `send-order-email`) | `VERIFIED LIVE` (all 5 `ACTIVE`, strict origin CORS allowlist) |
| **Workflow & AI Orchestration** | n8n Production Workflows (`n8n/instagram-sales-bot.json`, `n8n/matjari-advisor-workflow.json`) | `VERIFIED LIVE` (active, Supabase-backed, 0 errors in recent runs) |
| **Messaging API** | Meta Instagram Messaging API (`v27.0`) via encrypted `store_tokens` + `instagram-send-dm` proxy | `VERIFIED LIVE` (live demo account `@gecko.10507751`) |

---

## 2. Overall System Architecture

```mermaid
flowchart TB
    subgraph External["External Channels & Users"]
        CUST["Instagram Customers (DMs)"]
        OWNER["Store Owners (Browser / PWA)"]
    end

    subgraph Meta["Meta Platform"]
        IG_API["Instagram Graph API (v27.0)"]
        META_WH["Meta Webhooks (messages, postbacks)"]
    end

    subgraph Frontend["Merchant Web App — Firebase Hosting (dokkan-ai-jo.web.app)"]
        UI["7-Page RTL Dashboard: Home, Inbox, Orders, Products, Reports, Advisor, Settings"]
    end

    subgraph Supabase["Supabase Production (shmpytsbfquctkqdtcis)"]
        AUTH["Supabase Auth (JWT)"]
        DB["PostgreSQL 17: RLS Tables + Atomic RPCs + Realtime"]
        STORAGE["Storage: product-images"]
        EF_ADVISOR["Edge Function: ai-advisor"]
        EF_DM["Edge Function Proxy: instagram-send-dm (AES-256-GCM)"]
        EF_PUSH["Edge Function: send-web-push (VAPID)"]
        EF_WH["Edge Function: instagram-webhook-ingest (HMAC-SHA256)"]
    end

    subgraph Automation["n8n Production Workflows (n8n/)"]
        N8N_SALES["Instagram Sales Bot (2s debounce, vision, atomic orders)"]
        N8N_ADVISOR["AI Financial & Marketing Advisor (CFO/CMO + Web Search)"]
    end

    OWNER --> UI
    UI --> AUTH
    UI -->|"RLS-Scoped Queries & Realtime"| DB
    UI -->|"Product Images"| STORAGE
    UI -->|"Manual DM Reply"| EF_DM
    UI -->|"Daily Cards & Chat"| EF_ADVISOR
    UI -->|"Web Push Subscribe/Test"| EF_PUSH

    CUST <--> IG_API
    CUST --> META_WH
    META_WH --> N8N_SALES
    META_WH -.->|"Optional HMAC Gate"| EF_WH
    N8N_SALES <-->|"service_role RPCs"| DB
    N8N_SALES -->|"Send DM Reply (No Plaintext Token)"| EF_DM
    N8N_SALES -->|"Order / Handoff Alert"| EF_PUSH
    EF_DM -->|"Decrypt store_tokens"| DB
    EF_DM --> IG_API

    EF_ADVISOR -->|"Authenticated Snapshot + Secret Header"| N8N_ADVISOR
    N8N_ADVISOR -->|"Read-Only Store Analytics"| DB
```

---

## 3. Current Project Status (`2026-12-11`)

| # | Area / Component | Status | Verified Evidence & Notes |
| :--- | :--- | :--- | :--- |
| 1 | **Merchant Web Dashboard & PWA** | `VERIFIED LIVE` | Deployed at `https://dokkan-ai-jo.web.app` (`200 OK`, HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`). |
| 2 | **Supabase Database Schema & RLS** | `VERIFIED LIVE` | All `public` tables have RLS enabled; `get_my_store_id()` enforces tenant isolation; 4 internal tables are default-deny. |
| 3 | **Atomic Order & Inventory RPCs** | `VERIFIED LIVE` | `place_order_atomic`, `approve_order`, and `cancel_order_and_restock` are live and wired to both n8n and Dashboard manual/order flows. |
| 4 | **DM Ingest & Memory RPCs** | `VERIFIED LIVE` | `ingest_dm_and_load_context`, `get_recent_conversation_messages`, and `finalize_dm_reply` power persistent multi-turn memory and 2s debounce. |
| 5 | **Supabase Edge Functions (5)** | `VERIFIED LIVE` | `ai-advisor`, `instagram-send-dm`, `instagram-webhook-ingest`, `send-web-push`, `send-order-email` are all `ACTIVE` with strict CORS allowlist. |
| 6 | **Supabase Realtime (Inbox & Orders)** | `VERIFIED LIVE` | Live subscriptions update `/inbox`, `/orders`, and `/products` immediately without page refresh. |
| 7 | **n8n Instagram Sales Bot** | `VERIFIED LIVE` | Active (`n8n/instagram-sales-bot.json`), connected to Supabase RPCs and `instagram-send-dm` proxy; 0 errors in recent executions. |
| 8 | **n8n AI Financial & Marketing Advisor** | `VERIFIED LIVE` | Active (`n8n/matjari-advisor-workflow.json`), protected by `x-matjari-secret`, generates 3 daily action cards + Bento chat replies. |
| 9 | **Web Push Notifications** | `VERIFIED LIVE` | VAPID keys configured, `push_subscriptions` hardened, `send-web-push` validates allowed push hosts (SSRF-safe). |
| 10 | **Optional Order Email Workflow** | `OPTIONAL / INACTIVE` | Template available in `n8n/order-email-notification.json` (requires merchant Gmail OAuth2 + `x-matjari-secret` guard when enabled). |
| 11 | **Self-Service Meta OAuth Onboarding** | `POST-COMPETITION` | Live demo store token is encrypted in `store_tokens`; multi-merchant public OAuth onboarding requires Meta App Review. |

---

## 4. Security & Engineering Principles

1. **Zero-Trust Tenant Isolation:** Never trust client-supplied `store_id` or AI-supplied prices. Resolve `store_id` strictly server-side (`get_my_store_id()` for authenticated users, `stores.instagram_account_id` for webhooks) and compute all order totals inside `public.place_order_atomic(...)`.
2. **Token Isolation:** Instagram access tokens are stored encrypted (AES-256-GCM) in `public.store_tokens` and decrypted exclusively inside `instagram-send-dm` — never exposed to the browser or stored in plaintext in n8n.
3. **Sanitized Repository Exports:** All exported n8n workflows under `n8n/` use `REPLACE_WITH_YOUR_*` placeholders with zero secrets, zero personal chat IDs, and zero live credentials.
4. **100% Synthetic Demo Data:** All products, orders, customers, messages, and demo credentials in the live environment are synthetic test records created strictly for competition evaluation.
