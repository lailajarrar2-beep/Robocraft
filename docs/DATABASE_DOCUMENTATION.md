# Dokkan AI (دكّان AI) — Database Documentation

**Document Role:** Permanent Technical Reference — Supabase / PostgreSQL Architecture  
**Confirmed Production Supabase Project Ref:** `shmpytsbfquctkqdtcis`  
**Supabase API Base URL:** `https://shmpytsbfquctkqdtcis.supabase.co`  
**Database Engine:** PostgreSQL 17 (Supabase Managed)  
**Last Live Verification Date:** `2026-12-11`  
**Back to Hub:** [SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md](./SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md)

> [!NOTE]
> **Production Status Update (`2026-12-11`):** Since the `2026-11-28` baseline snapshot below, all subsequent migrations in `supabase/migrations/` have been applied live — including `approve_order`, `cancel_order_and_restock`, `ingest_dm_and_load_context`, `finalize_dm_reply`, `get_recent_conversation_messages`, `get_store_financial_snapshot`, `daily_insights`, `push_subscriptions` hardening, Supabase Realtime, and all 5 active Edge Functions. See [SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md](./SMARTBIZ_COMPLETE_TECHNICAL_DOCUMENTATION.md) for the live summary.

---

## Table of Contents

1. [Database Environment & Extensions](#1-database-environment--extensions)
2. [Recorded Migrations](#2-recorded-migrations)
3. [Complete Table Reference (All 15 Public Tables)](#3-complete-table-reference-all-15-public-tables)
4. [Entity-Relationship Diagram (Verified Live Schema)](#4-entity-relationship-diagram-verified-live-schema)
5. [Security, RLS & Advisor Audit](#5-security-rls--advisor-audit)
6. [Database Functions & Triggers](#6-database-functions--triggers)
7. [Supabase Storage (`product-images`)](#7-supabase-storage-product-images)
8. [Supabase Realtime & Edge Functions Status](#8-supabase-realtime--edge-functions-status)
9. [Planned / Not-Yet-Implemented Database Objects](#9-planned--not-yet-implemented-database-objects)
10. [Key Architectural Decisions & Reasoning](#10-key-architectural-decisions--reasoning)
11. [Database Verification Report Checklist](#11-database-verification-report-checklist)

---

## 1. Database Environment & Extensions

| Property | Verified Value | Status |
| :--- | :--- | :--- |
| **Project Ref** | `shmpytsbfquctkqdtcis` | `VERIFIED COMPLETE` |
| **Public Tables** | 15 tables (all with `rls_enabled = true`, `rls_forced = false`) | `VERIFIED COMPLETE` |
| **Public Functions** | 6 functions (`place_order_atomic`, `reset_product_stock_alerts`, `assign_order_number`, `get_my_store_id`, `set_updated_at`, `rls_auto_enable`) | `VERIFIED COMPLETE` |
| **Storage Buckets** | 1 private bucket (`product-images`) with 4 RLS policies on `storage.objects` | `VERIFIED COMPLETE` |
| **Supabase Vault Secrets** | `0` secrets stored in `vault.secrets` | `VERIFIED COMPLETE` |
| **Supabase Edge Functions** | `0` deployed (`[]`) | `PLANNED` |
| **Supabase Realtime Publication** | `0` tables in `pg_publication_tables` for `public` | `PLANNED` |

### Installed PostgreSQL Extensions

| Extension | Version | Purpose in SmartBiz AI |
| :--- | :--- | :--- |
| `plpgsql` | `1.0` | Procedural SQL for triggers and atomic RPCs (`place_order_atomic`) |
| `pgcrypto` | `1.3` | Cryptographic primitives (`gen_random_uuid()`, hashing) |
| `uuid-ossp` | `1.1` | Standard UUID generation support |
| `supabase_vault` | `0.3.2` | Installed; currently unused (`0` secrets). Encryption keys are planned for Edge Function Secrets instead. |
| `pg_stat_statements` | `1.11` | Query performance statistics |

---

## 2. Recorded Migrations

Verified directly from `supabase_migrations.schema_migrations` on `shmpytsbfquctkqdtcis`:

| Version | Migration Name / Purpose | Local Repo File | Status |
| :--- | :--- | :--- | :--- |
| `20261123165102` | Initial core multi-tenant schema (tables, composite FKs, indexes) | Applied directly via Supabase (not committed as a local file) | `VERIFIED COMPLETE` |
| `20261123165230` | RLS enablement, `get_my_store_id()`, tenant isolation policies, `set_updated_at()` triggers | Applied directly via Supabase (not committed as a local file) | `VERIFIED COMPLETE` |
| `20261123165409` | Order numbering (`store_order_counters`, `assign_order_number()`), operational tables & refinements | Applied directly via Supabase (not committed as a local file) | `VERIFIED COMPLETE` |
| `20261123185454` | Add `products.low_stock_alerted` & `out_of_stock_alerted`, `reset_product_stock_alerts()`, and `place_order_atomic(...)` | `supabase/migrations/20261123185454_add_product_stock_alert_flags_and_place_order_atomic.sql` | `VERIFIED COMPLETE` (RPC concurrency/HTTP: `IMPLEMENTED — NEEDS TESTING`) |
| `20261124162845` | Create private `product-images` bucket and 4 store-scoped RLS policies on `storage.objects` | `supabase/migrations/20261124162845_create_product_images_storage_bucket_and_rls.sql` | `VERIFIED COMPLETE` |

> [!NOTE]
> The first three baseline migrations (`20261123165102`, `20261123165230`, `20261123165409`) exist in the live database's `schema_migrations` table, while only the two subsequent migrations (`20261123185454`, `20261124162845`) exist as `.sql` files in `supabase/migrations/` in Git. Pulling a baseline migration snapshot (`supabase db pull`) into Git is recommended before onboarding additional environments.

---

## 3. Complete Table Reference (All 15 Public Tables)

All 15 tables reside in the `public` schema and enforce multi-tenant store isolation via `store_id` foreign keys and Row Level Security (RLS).

### 3.1 `public.stores`

- **Purpose:** Master tenant record representing one merchant's store, its Instagram Business/Creator identity, AI automation toggle, and low-stock alert threshold.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:** None (root tenant table).
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `name` | `text` | NO | — | Store display name |
| `instagram_account_id` | `text` | YES | `NULL` | `UNIQUE` (`stores_instagram_account_id_key`). Links webhook `entry[].id` to the tenant store. |
| `ig_username` | `text` | YES | `NULL` | Instagram handle for UI display |
| `token_expires_at` | `timestamptz` | YES | `NULL` | Non-secret metadata mirror of token expiry so authenticated merchants can see connection health without accessing `store_tokens`. |
| `low_stock_threshold` | `int4` | NO | `5` | `CHECK (low_stock_threshold >= 0)` |
| `ai_enabled` | `bool` | NO | `true` | Global store-level toggle for AI DM replies. **Must NOT be flipped to `false` on token revocation** (see `INSTAGRAM_INTEGRATION.md`). |
| `is_active` | `bool` | NO | `true` | Soft-disable flag for the store |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_stores_updated_at` |

- **Unique Constraints & Indexes:** PK on `(id)`; UNIQUE `stores_instagram_account_id_key` on `(instagram_account_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`).
  - `stores_select_own` (`SELECT`, `TO authenticated`): `USING (id = (SELECT public.get_my_store_id()))`
  - `stores_update_own` (`UPDATE`, `TO authenticated`): `USING` & `WITH CHECK` `id = (SELECT public.get_my_store_id())`
  - No `INSERT` or `DELETE` policy for `authenticated` (store provisioning is backend/service-role controlled).
- **Triggers:** `trg_stores_updated_at` (`BEFORE UPDATE` → `set_updated_at()`).
- **Used By:** Store Settings UI (planned), OAuth Callback Edge Function (planned), n8n Webhook Tenant Lookup (planned), `place_order_atomic()` (reads `low_stock_threshold`).
- **Status:** `VERIFIED COMPLETE`

---

### 3.2 `public.store_tokens`

- **Purpose:** Isolated credential vault table holding each store's encrypted Instagram access token. Separated from `stores` so merchant frontend queries can read store settings without ever touching token ciphertext.
- **Primary Key:** `store_id` (`uuid`, 1:1 with `stores`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `store_id` | `uuid` | NO | — | Primary Key, FK → `stores(id)` CASCADE |
| `access_token_encrypted` | `text` | NO | — | Planned format: `v1:<base64url_iv>:<base64url_ciphertext_with_gcm_tag>` (AES-256-GCM with `store_id` AAD) |
| `token_expires_at` | `timestamptz` | YES | `NULL` | Exact token expiration timestamp used by scheduled refresh job |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_store_tokens_updated_at` |

- **Unique Constraints & Indexes:** PK on `(store_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`), **0 policies** (intentional default-deny for `anon` and `authenticated`). Only `service_role` has DML privileges.
- **Triggers:** `trg_store_tokens_updated_at` (`BEFORE UPDATE` → `set_updated_at()`).
- **Used By:** Planned Edge Functions (`instagram-oauth-callback`, `instagram-send-dm`, `instagram-refresh-tokens`). Never accessed directly by frontend or n8n.
- **Status:** `VERIFIED COMPLETE` (schema); encryption/runtime usage `PLANNED`.

---

### 3.3 `public.users`

- **Purpose:** Maps Supabase Auth identities (`auth.users.id`) to a tenant `store_id` and role.
- **Primary Key:** `id` (`uuid`)
- **Foreign Keys:**
  - `id` → `auth.users(id) ON DELETE CASCADE`
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | — | PK, FK → `auth.users(id)` CASCADE |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `role` | `text` | NO | `'owner'` | `CHECK (role IN ('owner', 'staff'))`. Product model targets solo/SMB owners (no staff-management UI planned). |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_users_updated_at` |

- **Unique Constraints & Indexes:** PK on `(id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`).
  - `users_select_own_store` (`SELECT`, `TO authenticated`): scoped to `store_id = (SELECT public.get_my_store_id())`.
  - No self-service `INSERT`/`UPDATE`/`DELETE` policies for `authenticated` (prevents users from reassigning their own `store_id` or escalating `role`).
- **Triggers:** `trg_users_updated_at` (`BEFORE UPDATE` → `set_updated_at()`).
- **Used By:** `public.get_my_store_id()` (all RLS checks), planned Edge Function OAuth ownership verification.
- **Status:** `VERIFIED COMPLETE`

---

### 3.4 `public.products`

- **Purpose:** Multi-tenant product catalog with authoritative pricing, inventory count, active toggle, and stock-alert deduplication flags.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `name` | `text` | NO | — | Product title |
| `description` | `text` | YES | `NULL` | Product description for AI Sales Agent |
| `price` | `numeric` | NO | — | `CHECK (price >= 0)` — authoritative selling price used by `place_order_atomic` |
| `cost_price` | `numeric` | YES | `NULL` | `CHECK (cost_price IS NULL OR cost_price >= 0)` — optional merchant margin data |
| `stock_quantity` | `int4` | NO | `0` | `CHECK (stock_quantity >= 0)` — locked with `FOR UPDATE` during order placement |
| `is_active` | `bool` | NO | `true` | Only active products can be ordered via `place_order_atomic` |
| `low_stock_alerted` | `bool` | NO | `false` | Episode flag preventing duplicate low-stock alerts |
| `out_of_stock_alerted` | `bool` | NO | `false` | Episode flag preventing duplicate zero-stock alerts |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_products_updated_at` |

- **Unique Constraints & Indexes:** PK `(id)`; UNIQUE `(id, store_id)` (supports composite FKs from `product_images` and `order_items`).
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `products_store_isolation` (`ALL`, `TO authenticated`): `store_id = (SELECT public.get_my_store_id())`.
- **Triggers:**
  - `trg_products_updated_at` (`BEFORE UPDATE` → `set_updated_at()`)
  - `trg_products_reset_stock_alerts` (`BEFORE UPDATE OF stock_quantity` → `reset_product_stock_alerts()`)
- **Used By:** Products CRUD UI (planned), AI Sales Agent catalog lookup (planned), `place_order_atomic()`, `storage.objects` RLS policies.
- **Status:** `VERIFIED COMPLETE`

---

### 3.5 `public.product_images`

- **Purpose:** Metadata linking a product to its private Supabase Storage image objects inside the `product-images` bucket, enforcing at most one primary image per product.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:**
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
  - Composite `(product_id, store_id)` → `public.products(id, store_id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `product_id` | `uuid` | NO | — | Composite FK with `store_id` → `products(id, store_id)` |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `image_path` | `text` | NO | — | Storage object path `{store_id}/{product_id}/{filename}` (NOT a public URL) |
| `is_primary` | `bool` | NO | `false` | At most one `true` per `product_id` |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |

- **Unique Constraints & Indexes:** PK `(id)`; Partial UNIQUE index `uq_product_images_one_primary` ON `(product_id) WHERE is_primary = true`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `product_images_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** None.
- **Used By:** Product Management UI (planned), AI image-matching / product-card display (planned, via signed URLs).
- **Status:** `VERIFIED COMPLETE`

---

### 3.6 `public.customers`

- **Purpose:** Per-store customer CRM profile keyed by channel (`instagram`) and Instagram-scoped user ID (`external_id`).
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `channel` | `text` | NO | `'instagram'` | `CHECK (channel = 'instagram')` — reflects Instagram-only V1 scope |
| `external_id` | `text` | NO | — | Instagram Scoped User ID (IGSID) |
| `name` | `text` | YES | `NULL` | Customer full name |
| `phone` | `text` | YES | `NULL` | Delivery phone number |
| `address` | `text` | YES | `NULL` | Delivery address |
| `intent_status` | `text` | NO | `'browsing'` | `CHECK (intent_status IN ('browsing', 'interested', 'ready_to_buy', 'ordered'))` |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_customers_updated_at` |

- **Unique Constraints & Indexes:** PK `(id)`; UNIQUE `(id, store_id)`; UNIQUE `(store_id, channel, external_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `customers_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** `trg_customers_updated_at` (`BEFORE UPDATE` → `set_updated_at()`).
- **Used By:** n8n Customer Upsert (planned), `place_order_atomic()`, Merchant Dashboard CRM view (planned).
- **Status:** `VERIFIED COMPLETE`

---

### 3.7 `public.conversations`

- **Purpose:** Tracks customer chat threads, AI vs. human handoff mode (`ai` / `human`), open/closed lifecycle, and last activity timestamp.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:**
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
  - Composite `(customer_id, store_id)` → `public.customers(id, store_id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `customer_id` | `uuid` | NO | — | Composite FK → `customers(id, store_id)` CASCADE |
| `status` | `text` | NO | `'open'` | `CHECK (status IN ('open', 'closed'))` |
| `mode` | `text` | NO | `'ai'` | `CHECK (mode IN ('ai', 'human'))` — controls whether AI responds or pauses for merchant |
| `handoff_reason` | `text` | YES | `NULL` | Reason AI escalated to human (e.g., complaint, custom request, unmatched product image) |
| `last_message_at` | `timestamptz` | YES | `NULL` | Used for inbox sorting and 24h messaging window checks |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_conversations_updated_at` |

- **Unique Constraints & Indexes:** PK `(id)`; UNIQUE `(id, store_id)`; Partial UNIQUE index `uq_conversations_one_open_per_customer` ON `(store_id, customer_id) WHERE status = 'open'`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `conversations_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** `trg_conversations_updated_at` (`BEFORE UPDATE` → `set_updated_at()`).
- **Used By:** Inbox UI (planned), n8n persistent memory & handoff gate (planned), `place_order_atomic()`.
- **Status:** `VERIFIED COMPLETE`

---

### 3.8 `public.messages`

- **Purpose:** Persistent conversation history replacing n8n's volatile RAM `memoryBufferWindow`. Stores customer, AI, and human merchant messages with Meta `external_mid` deduplication.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:**
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
  - Composite `(conversation_id, store_id)` → `public.conversations(id, store_id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `conversation_id` | `uuid` | NO | — | Composite FK → `conversations(id, store_id)` CASCADE |
| `sender` | `text` | NO | — | `CHECK (sender IN ('customer', 'ai', 'human'))` |
| `msg_type` | `text` | NO | `'text'` | `CHECK (msg_type IN ('text', 'image', 'audio', 'video', 'file'))` |
| `body` | `text` | YES | `NULL` | Text body or non-sensitive placeholder (never store customer image URLs/files permanently) |
| `external_mid` | `text` | YES | `NULL` | `UNIQUE` (`messages_external_mid_key`) — Meta message ID (`mid`) |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |

- **Unique Constraints & Indexes:** PK `(id)`; UNIQUE `messages_external_mid_key` on `(external_mid)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `messages_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** None.
- **Used By:** n8n message persistence & AI context window loader (planned), Merchant Inbox UI (planned).
- **Status:** `VERIFIED COMPLETE`

---

### 3.9 `public.orders`

- **Purpose:** Customer order header with sequential per-store `order_number`, status lifecycle, authoritative total, and idempotent `source_message_id`.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:**
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
  - Composite `(customer_id, store_id)` → `public.customers(id, store_id) ON DELETE RESTRICT`
  - Composite `(conversation_id, store_id)` → `public.conversations(id, store_id) ON DELETE SET NULL (conversation_id)`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `customer_id` | `uuid` | NO | — | Composite FK → `customers(id, store_id)` RESTRICT |
| `conversation_id` | `uuid` | YES | `NULL` | Composite FK → `conversations(id, store_id)` SET NULL on `conversation_id` |
| `order_number` | `int4` | NO | — | `CHECK (order_number > 0)` — auto-assigned per store by `trg_orders_assign_number` |
| `status` | `text` | NO | `'pending'` | `CHECK (status IN ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled'))`. Always starts as `'pending'` pending merchant approval. |
| `total` | `numeric` | NO | `0` | `CHECK (total >= 0)` — computed server-side by `place_order_atomic` |
| `source_message_id` | `text` | YES | `NULL` | `UNIQUE` (`orders_source_message_id_key`) — idempotency key preventing duplicate orders on webhook/agent retries |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_orders_updated_at` |

- **Unique Constraints & Indexes:** PK `(id)`; UNIQUE `(id, store_id)`; UNIQUE `(store_id, order_number)`; UNIQUE `orders_source_message_id_key` on `(source_message_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `orders_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:**
  - `trg_orders_assign_number` (`BEFORE INSERT` → `assign_order_number()`)
  - `trg_orders_updated_at` (`BEFORE UPDATE` → `set_updated_at()`)
- **Used By:** `place_order_atomic()`, Merchant Orders UI (planned), Daily Reports & Business Advisor (planned).
- **Status:** `VERIFIED COMPLETE`

---

### 3.10 `public.order_items`

- **Purpose:** Multi-item line records for each order, capturing the historical `unit_price` at purchase time.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:**
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
  - Composite `(order_id, store_id)` → `public.orders(id, store_id) ON DELETE CASCADE`
  - Composite `(product_id, store_id)` → `public.products(id, store_id) ON DELETE RESTRICT`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `order_id` | `uuid` | NO | — | Composite FK → `orders(id, store_id)` CASCADE |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `product_id` | `uuid` | NO | — | Composite FK → `products(id, store_id)` RESTRICT |
| `quantity` | `int4` | NO | — | `CHECK (quantity > 0)` |
| `unit_price` | `numeric` | NO | — | `CHECK (unit_price >= 0)` — snapshot of `products.price` |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |

- **Unique Constraints & Indexes:** PK `(id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `order_items_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** None.
- **Used By:** `place_order_atomic()`, Order Detail UI (planned), Analytics (planned).
- **Status:** `VERIFIED COMPLETE`

---

### 3.11 `public.store_order_counters`

- **Purpose:** Atomic per-store monotonic counter backing human-friendly `orders.order_number` (`1, 2, 3...` per store without cross-tenant gaps).
- **Primary Key:** `store_id` (`uuid`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `store_id` | `uuid` | NO | — | Primary Key, FK → `stores(id)` CASCADE |
| `last_order_number` | `int4` | NO | `0` | `CHECK (last_order_number >= 0)` |

- **Unique Constraints & Indexes:** PK `(store_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`), **0 policies** (internal table updated exclusively by `SECURITY DEFINER` trigger function `assign_order_number()`).
- **Triggers:** None.
- **Used By:** `assign_order_number()`.
- **Status:** `VERIFIED COMPLETE`

---

### 3.12 `public.notifications`

- **Purpose:** In-app merchant notification feed for operational events (`low_stock`, `handoff`, `new_order`, `token_expiring`).
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `type` | `text` | NO | — | `CHECK (type IN ('low_stock', 'handoff', 'new_order', 'token_expiring'))` |
| `payload` | `jsonb` | NO | `'{}'` | Structured event metadata (e.g., `order_id`, `product_id`, `stock_quantity`, `reason`) |
| `is_read` | `bool` | NO | `false` | Read/unread state for merchant UI |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |

- **Unique Constraints & Indexes:** PK `(id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `notifications_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** None.
- **Used By:** `place_order_atomic()` (inserts `new_order` and `low_stock`), planned Edge Functions (`token_expiring`), planned n8n Handoff (`handoff`), Merchant Notification Bell UI (planned).
- **Status:** `VERIFIED COMPLETE`

---

### 3.13 `public.daily_reports`

- **Purpose:** Stores generated per-store daily operational summaries (one row per store per date) for the Merchant Dashboard and AI Business Advisor.
- **Primary Key:** `id` (`uuid`, default `gen_random_uuid()`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `uuid` | NO | `gen_random_uuid()` | Primary Key |
| `store_id` | `uuid` | NO | — | FK → `stores(id)` CASCADE |
| `report_date` | `date` | NO | — | Calendar date of report |
| `summary` | `jsonb` | NO | `'{}'` | Structured KPI metrics and AI commentary |
| `created_at` | `timestamptz` | NO | `now()` | Creation timestamp |
| `updated_at` | `timestamptz` | NO | `now()` | Maintained by `trg_daily_reports_updated_at` |

- **Unique Constraints & Indexes:** PK `(id)`; UNIQUE `(store_id, report_date)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`). `daily_reports_store_isolation` (`ALL`, `TO authenticated`).
- **Triggers:** `trg_daily_reports_updated_at` (`BEFORE UPDATE` → `set_updated_at()`).
- **Used By:** Planned Daily Report n8n workflow (replaces legacy Telegram report `ZdDcK7rMnjv4cDc7`), Dashboard Analytics UI (planned).
- **Status:** `VERIFIED COMPLETE` (schema); producer workflow `PLANNED`.

---

### 3.14 `public.customer_locks`

- **Purpose:** Short-lived per-customer processing lock preventing concurrent AI executions when a customer sends rapid-fire Instagram DMs.
- **Primary Key:** Composite `(store_id, customer_id)`
- **Foreign Keys:**
  - `store_id` → `public.stores(id) ON DELETE CASCADE`
  - Composite `(customer_id, store_id)` → `public.customers(id, store_id) ON DELETE CASCADE`
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `store_id` | `uuid` | NO | — | Part of composite PK, FK → `stores(id)` CASCADE |
| `customer_id` | `uuid` | NO | — | Part of composite PK, composite FK → `customers(id, store_id)` CASCADE |
| `expires_at` | `timestamptz` | NO | — | TTL expiration to prevent permanent deadlocks if a workflow crashes |
| `created_at` | `timestamptz` | NO | `now()` | Lock acquisition timestamp |

- **Unique Constraints & Indexes:** PK `(store_id, customer_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`), **0 policies** (`service_role` only).
- **Triggers:** None.
- **Used By:** Planned n8n Instagram DM workflow (replaces legacy n8n Data Table `soft_sell_locks`).
- **Status:** `VERIFIED COMPLETE` (schema); atomic lock RPC `PLANNED`.

---

### 3.15 `public.processed_webhook_events`

- **Purpose:** Idempotency log for Meta webhook deliveries (`mid` / event ID) so Meta retries never trigger duplicate AI replies or duplicate orders.
- **Primary Key:** `event_id` (`text`)
- **Foreign Keys:** `store_id` → `public.stores(id) ON DELETE CASCADE` (`store_id` is nullable)
- **Columns:**

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `event_id` | `text` | NO | — | Primary Key — unique webhook event or message ID |
| `store_id` | `uuid` | YES | `NULL` | FK → `stores(id)` CASCADE |
| `processed_at` | `timestamptz` | NO | `now()` | Processing timestamp (supports future TTL pruning) |

- **Unique Constraints & Indexes:** PK `(event_id)`.
- **RLS Status & Policies:** Enabled (`rls_enabled = true`), **0 policies** (`service_role` only).
- **Triggers:** None.
- **Used By:** Planned n8n Instagram webhook ingestion layer.
- **Status:** `VERIFIED COMPLETE` (schema); webhook integration `PLANNED`.

---

## 4. Entity-Relationship Diagram (Verified Live Schema)

> Only verified live tables and foreign-key relationships in `shmpytsbfquctkqdtcis` are shown. Planned tables (such as `oauth_states`) are intentionally excluded from this diagram and documented in [Section 9](#9-planned--not-yet-implemented-database-objects).

```mermaid
erDiagram
    stores ||--o| store_tokens : "has encrypted token (1:1)"
    stores ||--o| store_order_counters : "has order sequence (1:1)"
    stores ||--o{ users : "has members"
    stores ||--o{ products : "owns catalog"
    stores ||--o{ product_images : "scopes images"
    stores ||--o{ customers : "owns customers"
    stores ||--o{ conversations : "scopes conversations"
    stores ||--o{ messages : "scopes messages"
    stores ||--o{ orders : "owns orders"
    stores ||--o{ order_items : "scopes order items"
    stores ||--o{ notifications : "receives alerts"
    stores ||--o{ daily_reports : "has daily summaries"
    stores ||--o{ customer_locks : "scopes locks"
    stores ||--o{ processed_webhook_events : "logs webhook events"

    products ||--o{ product_images : "has images (composite FK)"
    products ||--o{ order_items : "referenced in items (RESTRICT)"

    customers ||--o{ conversations : "opens threads (composite FK)"
    customers ||--o{ orders : "places orders (RESTRICT)"
    customers ||--o| customer_locks : "locked during processing"

    conversations ||--o{ messages : "contains history (composite FK)"
    conversations ||--o{ orders : "originates orders (SET NULL)"

    orders ||--o{ order_items : "contains line items (CASCADE)"

    stores {
        uuid id PK
        text name
        text instagram_account_id UK
        text ig_username
        timestamptz token_expires_at
        int4 low_stock_threshold
        bool ai_enabled
        bool is_active
    }

    store_tokens {
        uuid store_id PK,FK
        text access_token_encrypted
        timestamptz token_expires_at
    }

    users {
        uuid id PK
        uuid store_id FK
        text role
    }

    products {
        uuid id PK
        uuid store_id FK
        text name
        numeric price
        int4 stock_quantity
        bool is_active
        bool low_stock_alerted
        bool out_of_stock_alerted
    }

    product_images {
        uuid id PK
        uuid product_id FK
        uuid store_id FK
        text image_path
        bool is_primary
    }

    customers {
        uuid id PK
        uuid store_id FK
        text channel
        text external_id
        text intent_status
    }

    conversations {
        uuid id PK
        uuid store_id FK
        uuid customer_id FK
        text status
        text mode
        text handoff_reason
        timestamptz last_message_at
    }

    messages {
        uuid id PK
        uuid store_id FK
        uuid conversation_id FK
        text sender
        text msg_type
        text body
        text external_mid UK
    }

    orders {
        uuid id PK
        uuid store_id FK
        uuid customer_id FK
        uuid conversation_id FK
        int4 order_number
        text status
        numeric total
        text source_message_id UK
    }

    order_items {
        uuid id PK
        uuid order_id FK
        uuid store_id FK
        uuid product_id FK
        int4 quantity
        numeric unit_price
    }

    store_order_counters {
        uuid store_id PK,FK
        int4 last_order_number
    }

    notifications {
        uuid id PK
        uuid store_id FK
        text type
        jsonb payload
        bool is_read
    }

    daily_reports {
        uuid id PK
        uuid store_id FK
        date report_date
        jsonb summary
    }

    customer_locks {
        uuid store_id PK,FK
        uuid customer_id PK,FK
        timestamptz expires_at
    }

    processed_webhook_events {
        text event_id PK
        uuid store_id FK
        timestamptz processed_at
    }
```

---

## 5. Security, RLS & Advisor Audit

### 5.1 Tenant Isolation Model

- **100% RLS Coverage:** Every table in `public` has `rls_enabled = true`.
- **Single Source of Tenant Identity:** Authenticated users are resolved to their store via `public.get_my_store_id()`, which queries `public.users WHERE id = auth.uid() LIMIT 1`. Every tenant policy wraps it in a scalar subquery `(SELECT public.get_my_store_id())` so PostgreSQL evaluates it once per statement (initPlan caching) rather than per row.
- **Composite Foreign Keys (`(entity_id, store_id)`):** Even if a backend bug attempted to link a `product_id` from Store A into an `order_item` of Store B, PostgreSQL enforces referential tenant integrity at the database constraint level.
- **Zero-Policy Internal Tables:** `store_tokens`, `store_order_counters`, `customer_locks`, and `processed_webhook_events` have RLS enabled and **0 policies**, guaranteeing default-deny for `anon` and `authenticated`.

### 5.2 Live Supabase Security Advisor Findings (`2026-11-28`)

| Advisor Lint | Severity | Affected Objects | Assessment |
| :--- | :--- | :--- | :--- |
| `rls_enabled_no_policy` | `INFO` | `customer_locks`, `processed_webhook_events`, `store_order_counters`, `store_tokens` | **Intentional & Safe.** These 4 tables are strictly internal/`service_role`-only. Default-deny with 0 policies is the desired posture. |
| `anon_security_definer_function_executable` | `WARN` | `public.rls_auto_enable` | **Low-Risk Hardening Item.** Event trigger function should have `EXECUTE` revoked from `PUBLIC` / `anon` / `authenticated` in a future hardening migration. |
| `authenticated_security_definer_function_executable` | `WARN` | `public.get_my_store_id`, `public.rls_auto_enable` | `get_my_store_id` is **required** to be executable by `authenticated` because RLS policies invoke it. `rls_auto_enable` can be revoked from `authenticated`. |

---

## 6. Database Functions & Triggers

### 6.1 Functions in `public`

| Function | Signature / Return | Security Mode | `search_path` | Purpose & Execution Grants |
| :--- | :--- | :--- | :--- | :--- |
| `place_order_atomic` | `(p_store_id uuid, p_customer_id uuid, p_source_message_id text, p_items jsonb, p_conversation_id uuid DEFAULT NULL) → jsonb` | `SECURITY INVOKER` | `''` | Atomic multi-item order creation. `EXECUTE` granted **ONLY** to `service_role` (revoked from `PUBLIC`, `anon`, `authenticated`). |
| `reset_product_stock_alerts` | `() → trigger` | `SECURITY INVOKER` | `''` | Resets `out_of_stock_alerted` when `stock_quantity > 0` and resets `low_stock_alerted` when `stock_quantity > stores.low_stock_threshold`. |
| `assign_order_number` | `() → trigger` | `SECURITY DEFINER` | `''` | Atomically increments `store_order_counters` and assigns sequential `NEW.order_number` per store. |
| `get_my_store_id` | `() → uuid` (`STABLE`) | `SECURITY DEFINER` | `''` | Returns the authenticated user's `store_id` from `public.users` without recursive RLS evaluation. |
| `set_updated_at` | `() → trigger` | `SECURITY INVOKER` | `''` | Sets `NEW.updated_at = now()` on every `BEFORE UPDATE`. |
| `rls_auto_enable` | `() → event_trigger` | `SECURITY DEFINER` | `'pg_catalog'` | Supabase helper that automatically enables RLS on newly created `public` tables. |

### 6.2 Deep Dive: `public.place_order_atomic(...)`

Implemented in `supabase/migrations/20261123185454_add_product_stock_alert_flags_and_place_order_atomic.sql`.

**Execution Flow:**
1. Validates `p_store_id`, `p_customer_id`, non-blank `p_source_message_id`, and non-empty JSON array `p_items`.
2. Acquires a transaction-scoped advisory lock (`pg_advisory_xact_lock`) keyed on `p_source_message_id` to serialize duplicate webhook retries.
3. Checks `public.orders` for an existing `source_message_id` — if found for the same store, returns `{ idempotent_replay: true, order_id, order_number, status, total }` without double-deducting stock.
4. Verifies store existence (`is_active = true`), customer ownership, and optional conversation ownership.
5. Aggregates duplicate `product_id` lines inside `p_items`, sorts `product_id` ascending to prevent deadlocks, and acquires row-level `FOR UPDATE` locks on `public.products`.
6. Validates every product exists in the store, `is_active = true`, and `stock_quantity >= requested_qty`. Computes authoritative `unit_price` and `total` strictly from `public.products.price` (never trusting AI-supplied prices).
7. Inserts `public.orders` with forced initial status `'pending'` (merchant approval required), inserts all `public.order_items`, and decrements `products.stock_quantity`.
8. Evaluates `low_stock_alerted` / `out_of_stock_alerted` episode flags and inserts `low_stock` / `new_order` rows into `public.notifications`.
9. Returns structured JSON summary.

**Verification Status:** Tested via single-session transactional rollback tests (`VERIFIED` logic). **Not yet tested:** multi-session concurrent race conditions or live HTTP PostgREST `/rest/v1/rpc/place_order_atomic` calls (`IMPLEMENTED — NEEDS TESTING`).

### 6.3 Active Triggers in `public`

| Trigger Name | Table | Timing / Event | Function |
| :--- | :--- | :--- | :--- |
| `trg_products_reset_stock_alerts` | `public.products` | `BEFORE UPDATE OF stock_quantity` | `reset_product_stock_alerts()` |
| `trg_orders_assign_number` | `public.orders` | `BEFORE INSERT` | `assign_order_number()` |
| `trg_conversations_updated_at` | `public.conversations` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_customers_updated_at` | `public.customers` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_daily_reports_updated_at` | `public.daily_reports` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_orders_updated_at` | `public.orders` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_products_updated_at` | `public.products` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_store_tokens_updated_at` | `public.store_tokens` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_stores_updated_at` | `public.stores` | `BEFORE UPDATE` | `set_updated_at()` |
| `trg_users_updated_at` | `public.users` | `BEFORE UPDATE` | `set_updated_at()` |

---

## 7. Supabase Storage (`product-images`)

Implemented in `supabase/migrations/20261124162845_create_product_images_storage_bucket_and_rls.sql`.

| Property | Verified Value |
| :--- | :--- |
| **Bucket ID** | `product-images` |
| **Visibility (`public`)** | `false` (private — requires authenticated request or signed URL) |
| **File Size Limit** | `5,242,880` bytes (5 MiB) |
| **Allowed MIME Types** | `image/jpeg`, `image/png`, `image/webp` |
| **Required Object Path Convention** | `{store_id}/{product_id}/{filename}` (exactly 2 folder levels) |

### Storage RLS Policies (`storage.objects`, `TO authenticated`)

1. `product_images_bucket_select_own_store` (`SELECT`): Enforces `bucket_id = 'product-images'`, 2-folder path depth, and `(storage.foldername(objects.name))[1] = (SELECT public.get_my_store_id()::text)`.
2. `product_images_bucket_insert_own_store` (`INSERT`): Same path + store prefix check **plus** `EXISTS` verification against `public.products` confirming `(storage.foldername(objects.name))[2]` is a real product owned by that store.
3. `product_images_bucket_update_own_store` (`UPDATE`): Same `USING` and `WITH CHECK` ownership verification (explicitly qualifies `objects.name` to avoid column shadowing with `products.name`).
4. `product_images_bucket_delete_own_store` (`DELETE`): Enforces bucket, 2-folder path depth, and store prefix match.

> [!NOTE]
> Customer-sent Instagram images are **explicitly prohibited** from being stored in `product-images` or any other Storage bucket. They are processed transiently in memory only.

---

## 8. Supabase Realtime & Edge Functions Status

- **Supabase Realtime:** `0` tables currently published in `supabase_realtime` (`pg_publication_tables` is empty). Realtime subscriptions for `messages`, `conversations`, `orders`, and `notifications` are `PLANNED` for the Merchant Dashboard.
- **Supabase Edge Functions:** `0` deployed (`list_edge_functions` returned `[]`). Planned functions (`instagram-oauth-start`, `instagram-oauth-callback`, `instagram-send-dm`, `instagram-refresh-tokens`, and optional `instagram-webhook-ingest`) are designed in Phase 2A/2B but not yet built or deployed.

---

## 9. Planned / Not-Yet-Implemented Database Objects

| Object | Type | Status | Purpose |
| :--- | :--- | :--- | :--- |
| `public.oauth_states` | Table | `PLANNED` | Stores SHA-256 `nonce_hash`, `store_id`, `user_id`, `expires_at`, `consumed_at` for single-use atomic OAuth CSRF & replay protection. |
| `public.acquire_customer_lock` | RPC Function | `PLANNED` | Atomic upsert/expiry check on `public.customer_locks` for n8n concurrency control. |
| Merchant order status RPC (e.g., `approve_order` / `cancel_order_and_restore_stock`) | RPC Function | `PLANNED` | Atomic stock restoration on cancellation and audit-safe order approval from the dashboard. |
| `pg_cron` scheduled jobs | Scheduled Jobs | `PLANNED` | Periodic cleanup of expired `customer_locks`, `oauth_states`, and old `processed_webhook_events`, plus daily token refresh trigger. |

---

## 10. Key Architectural Decisions & Reasoning

1. **Separating `store_tokens` from `stores`:** Prevents accidental token exposure through standard merchant UI `SELECT * FROM stores` queries while keeping `token_expires_at` mirrored on `stores` for safe UI status badges.
2. **Composite Foreign Keys `(entity_id, store_id)`:** Guarantees cross-tenant referential integrity at the database engine level, even for `service_role` automation calls that bypass RLS.
3. **Server-Side Atomic Order Placement (`place_order_atomic`):** Eliminates overselling race conditions, prevents AI prompt injection from altering product prices, ensures every order begins as `pending`, and makes webhook retries safe via `source_message_id` idempotency.
4. **Episode-Based Stock Alert Flags (`low_stock_alerted`, `out_of_stock_alerted`):** Prevents spamming merchants with repeated low-stock notifications on every subsequent sale until the merchant actually restocks above the threshold (automatically reset by `trg_products_reset_stock_alerts`).
5. **Private Storage Bucket (`product-images`) with Path-Enforced RLS:** Prevents unauthorized enumeration or cross-store image overwrites without requiring a custom upload proxy.

---

## 11. Database Verification Report Checklist

| Check | Result | Verification Date |
| :--- | :--- | :--- |
| Production project ref confirmed as `shmpytsbfquctkqdtcis` | PASS | `2026-11-28` |
| All 15 `public` tables inspected directly via Supabase MCP | PASS | `2026-11-28` |
| All 15 `public` tables have RLS enabled | PASS | `2026-11-28` |
| All 5 migrations confirmed in `supabase_migrations.schema_migrations` | PASS | `2026-11-28` |
| `place_order_atomic` exists, `SECURITY INVOKER`, `search_path = ''`, `service_role`-only | PASS | `2026-11-28` |
| `product-images` bucket private (5 MiB, jpeg/png/webp) + 4 RLS policies verified | PASS | `2026-11-28` |
| Security Advisors inspected; zero critical/error advisories | PASS | `2026-11-28` |
| Live row counts & end-to-end n8n-to-Supabase integration | NOT YET CONNECTED (0 live n8n Supabase nodes) | `2026-11-28` |
