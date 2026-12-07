-- Security hardening migration: push_subscriptions grants, RPC least-privilege,
-- storage RLS deduplication, and stricter products.image_url CHECK constraint.

-- 1. Fix public.push_subscriptions grants & covering index
REVOKE ALL ON TABLE public.push_subscriptions FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.push_subscriptions TO service_role;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions (user_id);

-- 2. Revoke PUBLIC/anon EXECUTE on place_order_atomic and reset_product_stock_alerts
REVOKE ALL ON FUNCTION public.place_order_atomic(uuid, uuid, text, jsonb, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.place_order_atomic(uuid, uuid, text, jsonb, uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.reset_product_stock_alerts() FROM PUBLIC, anon, authenticated;

-- 3. Drop duplicate looser permissive storage policies
DROP POLICY IF EXISTS "product_images_store_insert" ON storage.objects;
DROP POLICY IF EXISTS "product_images_store_update" ON storage.objects;
DROP POLICY IF EXISTS "product_images_store_delete" ON storage.objects;

-- 4. Tighten products.image_url CHECK constraint
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_image_url_no_data_uri;
ALTER TABLE public.products ADD CONSTRAINT products_image_url_no_data_uri
  CHECK (
    image_url IS NULL
    OR (length(image_url) <= 2048 AND btrim(image_url) ~* '^(https?://|/)')
  );
