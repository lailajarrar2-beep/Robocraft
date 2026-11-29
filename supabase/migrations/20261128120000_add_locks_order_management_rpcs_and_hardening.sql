-- ============================================================================
-- Migration: 20261128120000_add_locks_order_management_rpcs_and_hardening
-- Purpose:
--   1. public.acquire_customer_lock(uuid, uuid, integer) -> boolean (service_role only)
--   2. public.release_customer_lock(uuid, uuid) -> boolean (service_role only)
--   3. public.approve_order(uuid) -> jsonb (authenticated + service_role)
--   4. public.cancel_order_and_restore_stock(uuid) -> jsonb (authenticated + service_role)
--   5. Security Advisor hardening: revoke EXECUTE on public.rls_auto_enable()
-- ============================================================================

-- 1. Atomic TTL customer processing lock acquisition / expired-lock reclamation
CREATE OR REPLACE FUNCTION public.acquire_customer_lock(
  p_store_id uuid,
  p_customer_id uuid,
  p_ttl_seconds integer DEFAULT 60
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_store_id is required' USING ERRCODE = 'P0001';
  END IF;

  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_customer_id is required' USING ERRCODE = 'P0001';
  END IF;

  IF p_ttl_seconds IS NULL OR p_ttl_seconds <= 0 THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_ttl_seconds must be greater than 0' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.customer_locks (store_id, customer_id, expires_at)
  VALUES (
    p_store_id,
    p_customer_id,
    pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds)
  )
  ON CONFLICT (store_id, customer_id) DO UPDATE
  SET
    expires_at = EXCLUDED.expires_at,
    created_at = pg_catalog.now()
  WHERE public.customer_locks.expires_at <= pg_catalog.now();

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.acquire_customer_lock(uuid, uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.acquire_customer_lock(uuid, uuid, integer) FROM anon;
REVOKE ALL ON FUNCTION public.acquire_customer_lock(uuid, uuid, integer) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_customer_lock(uuid, uuid, integer) TO service_role;

-- 2. Explicit customer processing lock release
CREATE OR REPLACE FUNCTION public.release_customer_lock(
  p_store_id uuid,
  p_customer_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_store_id is required' USING ERRCODE = 'P0001';
  END IF;

  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_customer_id is required' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.customer_locks
  WHERE store_id = p_store_id
    AND customer_id = p_customer_id;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_customer_lock(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.release_customer_lock(uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.release_customer_lock(uuid, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.release_customer_lock(uuid, uuid) TO service_role;

-- 3. Merchant / service-role order approval (pending -> confirmed)
CREATE OR REPLACE FUNCTION public.approve_order(
  p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_store_id uuid;
  v_is_service boolean;
  v_order public.orders%ROWTYPE;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_order_id is required' USING ERRCODE = 'P0001';
  END IF;

  v_store_id := public.get_my_store_id();
  v_is_service := (auth.role() = 'service_role' OR pg_catalog.current_user = 'service_role');

  IF v_store_id IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'UNAUTHORIZED: store membership or service_role required' USING ERRCODE = '42501';
  END IF;

  SELECT o.*
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
    AND (v_is_service OR o.store_id = v_store_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: order (%) not found', p_order_id USING ERRCODE = 'P0001';
  END IF;

  IF v_order.status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS: order (%) has status "%" and cannot be approved',
      p_order_id, v_order.status USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.orders
  SET status = 'confirmed'
  WHERE id = v_order.id
    AND store_id = v_order.store_id
  RETURNING *
  INTO v_order;

  RETURN pg_catalog.jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'status', v_order.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_order(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_order(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.approve_order(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_order(uuid) TO service_role;

-- 4. Atomic order cancellation & stock restoration (pending/confirmed -> cancelled)
CREATE OR REPLACE FUNCTION public.cancel_order_and_restore_stock(
  p_order_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_store_id uuid;
  v_is_service boolean;
  v_order public.orders%ROWTYPE;
  v_item record;
  v_product_id uuid;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_order_id is required' USING ERRCODE = 'P0001';
  END IF;

  v_store_id := public.get_my_store_id();
  v_is_service := (auth.role() = 'service_role' OR pg_catalog.current_user = 'service_role');

  IF v_store_id IS NULL AND NOT v_is_service THEN
    RAISE EXCEPTION 'UNAUTHORIZED: store membership or service_role required' USING ERRCODE = '42501';
  END IF;

  SELECT o.*
  INTO v_order
  FROM public.orders o
  WHERE o.id = p_order_id
    AND (v_is_service OR o.store_id = v_store_id)
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: order (%) not found', p_order_id USING ERRCODE = 'P0001';
  END IF;

  IF v_order.status NOT IN ('pending', 'confirmed') THEN
    RAISE EXCEPTION 'INVALID_STATUS: order (%) has status "%" and cannot be cancelled',
      p_order_id, v_order.status USING ERRCODE = 'P0001';
  END IF;

  FOR v_item IN
    SELECT oi.product_id, oi.quantity
    FROM public.order_items oi
    WHERE oi.order_id = v_order.id
      AND oi.store_id = v_order.store_id
    ORDER BY oi.product_id ASC, oi.id ASC
  LOOP
    SELECT p.id
    INTO v_product_id
    FROM public.products p
    WHERE p.id = v_item.product_id
      AND p.store_id = v_order.store_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'NOT_FOUND: product (%) in order (%) no longer exists in store (%)',
        v_item.product_id, v_order.id, v_order.store_id USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.products
    SET stock_quantity = stock_quantity + v_item.quantity
    WHERE id = v_item.product_id
      AND store_id = v_order.store_id;
  END LOOP;

  UPDATE public.orders
  SET status = 'cancelled'
  WHERE id = v_order.id
    AND store_id = v_order.store_id
  RETURNING *
  INTO v_order;

  RETURN pg_catalog.jsonb_build_object(
    'order_id', v_order.id,
    'order_number', v_order.order_number,
    'status', v_order.status,
    'restored', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_order_and_restore_stock(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_order_and_restore_stock(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.cancel_order_and_restore_stock(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_order_and_restore_stock(uuid) TO service_role;

-- 5. Security Advisor hardening: restrict rls_auto_enable()
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
