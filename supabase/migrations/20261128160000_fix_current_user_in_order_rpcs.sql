-- Fix pg_catalog.current_user syntax error in approve_order and cancel_order_and_restore_stock
-- (In PostgreSQL, current_user is a SQL keyword and cannot be schema-qualified as pg_catalog.current_user.)

CREATE OR REPLACE FUNCTION public.approve_order(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  v_store_id uuid;
  v_is_service boolean;
  v_order public.orders%ROWTYPE;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_order_id is required' USING ERRCODE = 'P0001';
  END IF;

  v_store_id := public.get_my_store_id();
  v_is_service := (auth.role() = 'service_role' OR current_user IN ('service_role', 'postgres'));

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
$function$;

CREATE OR REPLACE FUNCTION public.cancel_order_and_restore_stock(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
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
  v_is_service := (auth.role() = 'service_role' OR current_user IN ('service_role', 'postgres'));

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
$function$;
