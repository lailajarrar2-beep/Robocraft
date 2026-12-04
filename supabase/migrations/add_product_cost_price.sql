-- ============================================================================
-- Migration: add_product_cost_price
-- Purpose:
--   1. Ensure public.products.cost_price exists as numeric(10,2) NOT NULL DEFAULT 0
--      with non-negative CHECK constraint so merchants track purchase cost & profit.
--   2. Add public.order_items.unit_cost numeric(10,2) NOT NULL DEFAULT 0 to snapshot
--      historical product cost per line item for accurate profit reporting.
-- ============================================================================

BEGIN;

-- 1. Products: purchase cost price per unit (JOD)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS cost_price numeric(10,2) NOT NULL DEFAULT 0;

UPDATE public.products
SET cost_price = 0
WHERE cost_price IS NULL;

ALTER TABLE public.products
  ALTER COLUMN cost_price TYPE numeric(10,2) USING ROUND(COALESCE(cost_price, 0)::numeric, 2),
  ALTER COLUMN cost_price SET DEFAULT 0,
  ALTER COLUMN cost_price SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_cost_price_non_negative'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_cost_price_non_negative CHECK (cost_price >= 0);
  END IF;
END
$$;

COMMENT ON COLUMN public.products.cost_price IS
  'Merchant purchase/wholesale cost per unit in JOD for automatic net profit calculation.';

-- 2. Order Items: snapshot historical unit cost at order time
ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS unit_cost numeric(10,2) NOT NULL DEFAULT 0;

-- Backfill existing order_items with their current product cost_price where unset
UPDATE public.order_items oi
SET unit_cost = COALESCE(p.cost_price, 0)
FROM public.products p
WHERE oi.product_id = p.id
  AND oi.store_id = p.store_id
  AND oi.unit_cost = 0
  AND p.cost_price > 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'order_items_unit_cost_non_negative'
      AND conrelid = 'public.order_items'::regclass
  ) THEN
    ALTER TABLE public.order_items
      ADD CONSTRAINT order_items_unit_cost_non_negative CHECK (unit_cost >= 0);
  END IF;
END
$$;

COMMENT ON COLUMN public.order_items.unit_cost IS
  'Historical snapshot of products.cost_price at purchase time to preserve accurate profit reports.';

COMMIT;
