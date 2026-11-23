-- ============================================================================
-- Migration: 20261123185454_add_product_stock_alert_flags_and_place_order_atomic
-- Purpose:
--   Records the live Supabase implementation of:
--     1. public.products stock-alert episode flags (low_stock_alerted, out_of_stock_alerted)
--     2. public.reset_product_stock_alerts() + trg_products_reset_stock_alerts
--     3. public.place_order_atomic(...) atomic multi-item order & stock RPC
--     4. Strict EXECUTE permission lockdown on place_order_atomic to service_role
-- ============================================================================

-- 1. Minimal schema addition on public.products for reliable low-stock / zero-stock episode deduplication
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS low_stock_alerted boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS out_of_stock_alerted boolean NOT NULL DEFAULT false;

-- 2. Trigger function to restore alert eligibility automatically when a product is restocked
CREATE OR REPLACE FUNCTION public.reset_product_stock_alerts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_threshold integer;
BEGIN
  IF NEW.stock_quantity > OLD.stock_quantity THEN
    SELECT s.low_stock_threshold
    INTO v_threshold
    FROM public.stores s
    WHERE s.id = NEW.store_id;

    IF NEW.stock_quantity > 0 THEN
      NEW.out_of_stock_alerted := false;
    END IF;

    IF v_threshold IS NOT NULL AND NEW.stock_quantity > v_threshold THEN
      NEW.low_stock_alerted := false;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trg_products_reset_stock_alerts
  BEFORE UPDATE OF stock_quantity ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.reset_product_stock_alerts();

-- 3. Atomic multi-item order creation & inventory deduction RPC
CREATE OR REPLACE FUNCTION public.place_order_atomic(
  p_store_id uuid,
  p_customer_id uuid,
  p_source_message_id text,
  p_items jsonb,
  p_conversation_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_source_message_id text;
  v_low_stock_threshold integer;
  v_store_active boolean;

  v_elem jsonb;
  v_product_id_text text;
  v_qty_text text;
  v_product_id uuid;
  v_product_ids uuid[] := ARRAY[]::uuid[];
  v_locked_count integer := 0;

  v_existing_order public.orders%ROWTYPE;
  v_existing_items jsonb;

  v_total numeric := 0;
  v_order_id uuid;
  v_order_number integer;
  v_order_created_at timestamptz;

  v_item record;
  v_new_stock integer;
  v_line_total numeric;
  v_emit_low_stock boolean;
  v_new_low_alerted boolean;
  v_new_out_alerted boolean;

  v_items_out jsonb := '[]'::jsonb;
  v_low_stock_alerts jsonb := '[]'::jsonb;
  v_alert_record record;
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_store_id is required' USING ERRCODE = 'P0001';
  END IF;

  IF p_customer_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_customer_id is required' USING ERRCODE = 'P0001';
  END IF;

  v_source_message_id := NULLIF(btrim(p_source_message_id), '');
  IF v_source_message_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_source_message_id is required' USING ERRCODE = 'P0001';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_items must be a non-empty JSON array' USING ERRCODE = 'P0001';
  END IF;

  FOR v_elem IN
    SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_INPUT: each item must be a JSON object' USING ERRCODE = 'P0001';
    END IF;

    IF NOT (v_elem ? 'product_id') OR jsonb_typeof(v_elem -> 'product_id') <> 'string' THEN
      RAISE EXCEPTION 'INVALID_INPUT: item.product_id must be a UUID string' USING ERRCODE = 'P0001';
    END IF;

    v_product_id_text := v_elem ->> 'product_id';
    IF v_product_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'INVALID_INPUT: invalid product_id UUID format (%)', v_product_id_text USING ERRCODE = 'P0001';
    END IF;
    v_product_id := v_product_id_text::uuid;

    IF NOT (v_elem ? 'quantity') OR jsonb_typeof(v_elem -> 'quantity') <> 'number' THEN
      RAISE EXCEPTION 'INVALID_INPUT: item.quantity must be a positive integer' USING ERRCODE = 'P0001';
    END IF;

    v_qty_text := v_elem ->> 'quantity';
    IF v_qty_text !~ '^[1-9][0-9]{0,9}$' OR v_qty_text::bigint > 2147483647 THEN
      RAISE EXCEPTION 'INVALID_INPUT: item.quantity must be a positive integer without decimals (%)', v_qty_text USING ERRCODE = 'P0001';
    END IF;

    IF v_product_id = ANY(v_product_ids) THEN
      RAISE EXCEPTION 'DUPLICATE_PRODUCT: duplicate product_id (%) in p_items', v_product_id USING ERRCODE = 'P0001';
    END IF;

    v_product_ids := array_append(v_product_ids, v_product_id);
  END LOOP;

  SELECT s.low_stock_threshold, s.is_active
  INTO v_low_stock_threshold, v_store_active
  FROM public.stores s
  WHERE s.id = p_store_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: store (%) not found', p_store_id USING ERRCODE = 'P0001';
  END IF;

  IF v_store_active IS NOT TRUE THEN
    RAISE EXCEPTION 'STORE_INACTIVE: store (%) is not active', p_store_id USING ERRCODE = 'P0001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.customers c
    WHERE c.id = p_customer_id
      AND c.store_id = p_store_id
  ) THEN
    RAISE EXCEPTION 'NOT_FOUND: customer (%) does not belong to store (%)', p_customer_id, p_store_id USING ERRCODE = 'P0001';
  END IF;

  IF p_conversation_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.conversations cv
      WHERE cv.id = p_conversation_id
        AND cv.store_id = p_store_id
        AND cv.customer_id = p_customer_id
    ) THEN
      RAISE EXCEPTION 'NOT_FOUND: conversation (%) does not belong to customer (%) in store (%)',
        p_conversation_id, p_customer_id, p_store_id USING ERRCODE = 'P0001';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('orders:source_message_id:' || v_source_message_id, 0)
  );

  SELECT *
  INTO v_existing_order
  FROM public.orders o
  WHERE o.source_message_id = v_source_message_id;

  IF FOUND THEN
    IF v_existing_order.store_id <> p_store_id OR v_existing_order.customer_id <> p_customer_id THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: source_message_id (%) already belongs to another store or customer',
        v_source_message_id USING ERRCODE = 'P0001';
    END IF;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'product_id', oi.product_id,
          'product_name', p.name,
          'quantity', oi.quantity,
          'unit_price', oi.unit_price,
          'line_total', oi.quantity * oi.unit_price,
          'remaining_stock', p.stock_quantity
        )
        ORDER BY oi.product_id ASC, oi.id ASC
      ),
      '[]'::jsonb
    )
    INTO v_existing_items
    FROM public.order_items oi
    JOIN public.products p
      ON p.id = oi.product_id
     AND p.store_id = oi.store_id
    WHERE oi.order_id = v_existing_order.id
      AND oi.store_id = p_store_id;

    RETURN jsonb_build_object(
      'order_id', v_existing_order.id,
      'store_id', v_existing_order.store_id,
      'customer_id', v_existing_order.customer_id,
      'conversation_id', v_existing_order.conversation_id,
      'order_number', v_existing_order.order_number,
      'status', v_existing_order.status,
      'total', v_existing_order.total,
      'source_message_id', v_existing_order.source_message_id,
      'is_duplicate', true,
      'created_at', v_existing_order.created_at,
      'items', v_existing_items,
      'low_stock_alerts_created', '[]'::jsonb
    );
  END IF;

  PERFORM p.id
  FROM public.products p
  WHERE p.store_id = p_store_id
    AND p.id = ANY(v_product_ids)
  ORDER BY p.id ASC
  FOR UPDATE;

  GET DIAGNOSTICS v_locked_count = ROW_COUNT;
  IF v_locked_count <> cardinality(v_product_ids) THEN
    RAISE EXCEPTION 'NOT_FOUND: one or more requested products do not exist in store (%)', p_store_id USING ERRCODE = 'P0001';
  END IF;

  FOR v_item IN
    SELECT
      p.id AS product_id,
      p.name AS product_name,
      p.price AS unit_price,
      p.stock_quantity AS old_stock,
      p.is_active,
      p.low_stock_alerted,
      p.out_of_stock_alerted,
      req.quantity AS requested_qty
    FROM jsonb_to_recordset(p_items) AS req(product_id uuid, quantity integer)
    JOIN public.products p
      ON p.id = req.product_id
     AND p.store_id = p_store_id
    ORDER BY p.id ASC
  LOOP
    IF v_item.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'PRODUCT_INACTIVE: product "%" (%) is inactive',
        v_item.product_name, v_item.product_id USING ERRCODE = 'P0001';
    END IF;

    IF v_item.old_stock < v_item.requested_qty THEN
      RAISE EXCEPTION 'INSUFFICIENT_STOCK: product "%" (%) has % left, requested %',
        v_item.product_name, v_item.product_id, v_item.old_stock, v_item.requested_qty USING ERRCODE = 'P0001';
    END IF;

    v_new_stock := v_item.old_stock - v_item.requested_qty;
    v_line_total := v_item.unit_price * v_item.requested_qty;
    v_total := v_total + v_line_total;

    v_emit_low_stock := false;
    v_new_low_alerted := v_item.low_stock_alerted;
    v_new_out_alerted := v_item.out_of_stock_alerted;

    IF v_new_stock = 0 THEN
      IF v_item.out_of_stock_alerted IS NOT TRUE THEN
        v_emit_low_stock := true;
        v_new_out_alerted := true;
        v_new_low_alerted := true;
      END IF;
    ELSIF v_new_stock <= v_low_stock_threshold THEN
      IF v_item.low_stock_alerted IS NOT TRUE THEN
        v_emit_low_stock := true;
        v_new_low_alerted := true;
      END IF;
    END IF;

    UPDATE public.products
    SET
      stock_quantity = v_new_stock,
      low_stock_alerted = v_new_low_alerted,
      out_of_stock_alerted = v_new_out_alerted
    WHERE id = v_item.product_id
      AND store_id = p_store_id;

    v_items_out := v_items_out || jsonb_build_object(
      'product_id', v_item.product_id,
      'product_name', v_item.product_name,
      'quantity', v_item.requested_qty,
      'unit_price', v_item.unit_price,
      'line_total', v_line_total,
      'remaining_stock', v_new_stock
    );

    IF v_emit_low_stock THEN
      v_low_stock_alerts := v_low_stock_alerts || jsonb_build_object(
        'product_id', v_item.product_id,
        'product_name', v_item.product_name,
        'remaining_stock', v_new_stock,
        'threshold', v_low_stock_threshold,
        'is_out_of_stock', (v_new_stock = 0)
      );
    END IF;
  END LOOP;

  INSERT INTO public.orders (
    store_id,
    customer_id,
    conversation_id,
    order_number,
    status,
    total,
    source_message_id
  )
  VALUES (
    p_store_id,
    p_customer_id,
    p_conversation_id,
    NULL,
    'pending',
    v_total,
    v_source_message_id
  )
  RETURNING id, order_number, created_at
  INTO v_order_id, v_order_number, v_order_created_at;

  INSERT INTO public.order_items (
    order_id,
    store_id,
    product_id,
    quantity,
    unit_price
  )
  SELECT
    v_order_id,
    p_store_id,
    p.id,
    req.quantity,
    p.price
  FROM jsonb_to_recordset(p_items) AS req(product_id uuid, quantity integer)
  JOIN public.products p
    ON p.id = req.product_id
   AND p.store_id = p_store_id
  ORDER BY p.id ASC;

  UPDATE public.customers
  SET intent_status = 'ordered'
  WHERE id = p_customer_id
    AND store_id = p_store_id;

  INSERT INTO public.notifications (store_id, type, payload)
  VALUES (
    p_store_id,
    'new_order',
    jsonb_build_object(
      'order_id', v_order_id,
      'order_number', v_order_number,
      'customer_id', p_customer_id,
      'status', 'pending',
      'requires_merchant_approval', true,
      'action_required', 'review_and_approve',
      'total', v_total,
      'items_count', cardinality(v_product_ids)
    )
  );

  FOR v_alert_record IN
    SELECT
      (elem ->> 'product_id')::uuid AS product_id,
      elem ->> 'product_name' AS product_name,
      (elem ->> 'remaining_stock')::integer AS remaining_stock,
      (elem ->> 'threshold')::integer AS threshold,
      (elem ->> 'is_out_of_stock')::boolean AS is_out_of_stock
    FROM jsonb_array_elements(v_low_stock_alerts) AS elem
  LOOP
    INSERT INTO public.notifications (store_id, type, payload)
    VALUES (
      p_store_id,
      'low_stock',
      jsonb_build_object(
        'product_id', v_alert_record.product_id,
        'product_name', v_alert_record.product_name,
        'stock_quantity', v_alert_record.remaining_stock,
        'threshold', v_alert_record.threshold,
        'is_out_of_stock', v_alert_record.is_out_of_stock,
        'order_id', v_order_id,
        'order_number', v_order_number
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'store_id', p_store_id,
    'customer_id', p_customer_id,
    'conversation_id', p_conversation_id,
    'order_number', v_order_number,
    'status', 'pending',
    'total', v_total,
    'source_message_id', v_source_message_id,
    'is_duplicate', false,
    'created_at', v_order_created_at,
    'items', v_items_out,
    'low_stock_alerts_created', v_low_stock_alerts
  );
END;
$$;

-- 4. Lock down EXECUTE permissions strictly to service_role (plus postgres owner)
REVOKE ALL ON FUNCTION public.place_order_atomic(uuid, uuid, text, jsonb, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.place_order_atomic(uuid, uuid, text, jsonb, uuid) FROM anon;
REVOKE ALL ON FUNCTION public.place_order_atomic(uuid, uuid, text, jsonb, uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.place_order_atomic(uuid, uuid, text, jsonb, uuid) TO service_role;
