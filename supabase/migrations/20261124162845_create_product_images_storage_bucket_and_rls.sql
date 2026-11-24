-- ============================================================================
-- Migration: 20261124162845_create_product_images_storage_bucket_and_rls
-- Purpose:
--   1. Create private Storage bucket `product-images` (5 MB max, JPEG/PNG/WEBP).
--   2. Add store-isolated Storage RLS policies on `storage.objects` for
--      authenticated store owners via `public.get_my_store_id()`.
--   3. Enforce `{store_id}/{product_id}/{filename}` path ownership on upload/update.
-- ============================================================================

-- 1. Create or update the private `product-images` bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'product-images',
  'product-images',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Store-isolated Storage RLS policies on `storage.objects` (authenticated store owners)
CREATE POLICY product_images_bucket_select_own_store
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND array_length(storage.foldername(objects.name), 1) = 2
    AND (storage.foldername(objects.name))[1] = (SELECT public.get_my_store_id()::text)
  );

CREATE POLICY product_images_bucket_insert_own_store
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-images'
    AND array_length(storage.foldername(objects.name), 1) = 2
    AND NULLIF(btrim(storage.filename(objects.name)), '') IS NOT NULL
    AND storage.filename(objects.name) NOT IN ('.', '..')
    AND (storage.foldername(objects.name))[1] = (SELECT public.get_my_store_id()::text)
    AND EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id::text = (storage.foldername(objects.name))[2]
        AND p.store_id = (SELECT public.get_my_store_id())
    )
  );

CREATE POLICY product_images_bucket_update_own_store
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND array_length(storage.foldername(objects.name), 1) = 2
    AND (storage.foldername(objects.name))[1] = (SELECT public.get_my_store_id()::text)
  )
  WITH CHECK (
    bucket_id = 'product-images'
    AND array_length(storage.foldername(objects.name), 1) = 2
    AND NULLIF(btrim(storage.filename(objects.name)), '') IS NOT NULL
    AND storage.filename(objects.name) NOT IN ('.', '..')
    AND (storage.foldername(objects.name))[1] = (SELECT public.get_my_store_id()::text)
    AND EXISTS (
      SELECT 1
      FROM public.products p
      WHERE p.id::text = (storage.foldername(objects.name))[2]
        AND p.store_id = (SELECT public.get_my_store_id())
    )
  );

CREATE POLICY product_images_bucket_delete_own_store
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'product-images'
    AND array_length(storage.foldername(objects.name), 1) = 2
    AND (storage.foldername(objects.name))[1] = (SELECT public.get_my_store_id()::text)
  );
