-- ============================================================================
-- Migration: add_advisor_cards_and_competitor_pricing
-- Purpose (ADDITIVE ONLY):
--   1. Add cards jsonb DEFAULT '[]'::jsonb to public.daily_insights to store
--      the 3 daily evidence-based action cards and their pending/accepted/dismissed status.
--   2. Add optional competitor_price numeric(10,2) NULL and competitor_name text NULL
--      to public.products for manual competitor pricing & AI advisor comparisons.
-- ============================================================================

ALTER TABLE public.daily_insights
  ADD COLUMN IF NOT EXISTS cards jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.daily_insights.cards IS
  'Stores the 3 daily evidence-based AI action cards and their pending | accepted | dismissed status.';

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS competitor_price numeric(10,2) NULL,
  ADD COLUMN IF NOT EXISTS competitor_name text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_competitor_price_non_negative'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_competitor_price_non_negative
      CHECK (competitor_price IS NULL OR competitor_price >= 0);
  END IF;
END
$$;

COMMENT ON COLUMN public.products.competitor_price IS
  'Optional manually entered competitor retail price in JOD for price positioning and AI advisor comparisons.';

COMMENT ON COLUMN public.products.competitor_name IS
  'Optional competitor store or brand name associated with competitor_price.';
