-- ============================================================================
-- Migration: 20261128141500_add_ingest_dm_and_load_context_rpc
-- Purpose:
--   Single atomic RPC that replaces ~9 sequential n8n -> Supabase round-trips
--   on the Instagram DM hot path:
--     store lookup, webhook dedup, customer upsert, open conversation get/create,
--     inbound message insert, conversation touch, AI gate, customer lock,
--     last-15 messages + active products load.
--   Callable by service_role ONLY.
-- Notes:
--   * public.messages stores the text in column `body` (p_content -> body).
--   * The current event's message is excluded from `recent_messages` because
--     the workflow passes it separately as the "new customer message".
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ingest_dm_and_load_context(
  p_instagram_account_id text,
  p_event_id text,
  p_sender_igsid text,
  p_sender_name text,
  p_msg_type text,
  p_content text,
  p_ttl_seconds int DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_store public.stores%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_conv public.conversations%ROWTYPE;
  v_rows integer;
  v_msg_type text;
  v_name text;
  v_locked boolean;
  v_recent jsonb;
  v_products jsonb;
BEGIN
  IF coalesce(btrim(p_instagram_account_id), '') = ''
     OR coalesce(btrim(p_event_id), '') = ''
     OR coalesce(btrim(p_sender_igsid), '') = '' THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'invalid_input');
  END IF;

  -- a) Resolve active store
  SELECT s.*
  INTO v_store
  FROM public.stores s
  WHERE s.instagram_account_id = btrim(p_instagram_account_id)
    AND s.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'store_not_found');
  END IF;

  -- b) Idempotent webhook event dedup
  INSERT INTO public.processed_webhook_events (event_id, store_id)
  VALUES (btrim(p_event_id), v_store.id)
  ON CONFLICT (event_id) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'duplicate_event');
  END IF;

  -- c) Customer upsert (name only updated when a non-empty name is provided)
  v_name := NULLIF(btrim(coalesce(p_sender_name, '')), '');

  INSERT INTO public.customers (store_id, channel, external_id, name)
  VALUES (v_store.id, 'instagram', btrim(p_sender_igsid), v_name)
  ON CONFLICT (store_id, channel, external_id) DO UPDATE
    SET name = COALESCE(v_name, public.customers.name)
  RETURNING * INTO v_customer;

  -- d) Open conversation get-or-create
  SELECT c.*
  INTO v_conv
  FROM public.conversations c
  WHERE c.store_id = v_store.id
    AND c.customer_id = v_customer.id
    AND c.status = 'open'
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.conversations (store_id, customer_id, status, mode, last_message_at)
    VALUES (v_store.id, v_customer.id, 'open', 'ai', pg_catalog.now())
    ON CONFLICT (store_id, customer_id) WHERE status = 'open' DO NOTHING
    RETURNING * INTO v_conv;

    IF v_conv.id IS NULL THEN
      SELECT c.*
      INTO v_conv
      FROM public.conversations c
      WHERE c.store_id = v_store.id
        AND c.customer_id = v_customer.id
        AND c.status = 'open'
      LIMIT 1;
    END IF;
  END IF;

  -- Inbound customer message (never stores media URLs, only a placeholder body)
  v_msg_type := CASE
    WHEN p_msg_type IN ('text', 'image', 'audio', 'video', 'file') THEN p_msg_type
    ELSE 'text'
  END;

  INSERT INTO public.messages (store_id, conversation_id, sender, msg_type, body, external_mid)
  VALUES (v_store.id, v_conv.id, 'customer', v_msg_type, p_content, btrim(p_event_id))
  ON CONFLICT (external_mid) DO NOTHING;

  UPDATE public.conversations
  SET last_message_at = pg_catalog.now()
  WHERE id = v_conv.id
    AND store_id = v_store.id
  RETURNING * INTO v_conv;

  -- e) AI gate
  IF NOT v_store.ai_enabled OR v_conv.mode <> 'ai' THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'ai_disabled_or_human_mode');
  END IF;

  -- f) Customer processing lock
  v_locked := public.acquire_customer_lock(v_store.id, v_customer.id, coalesce(p_ttl_seconds, 60));
  IF NOT coalesce(v_locked, false) THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'customer_locked');
  END IF;

  -- g) Last 15 prior messages (oldest -> newest) + active products
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'sender', m.sender,
        'msg_type', m.msg_type,
        'body', m.body,
        'created_at', m.created_at
      )
      ORDER BY m.created_at ASC, m.id ASC
    ),
    '[]'::jsonb
  )
  INTO v_recent
  FROM (
    SELECT mm.id, mm.sender, mm.msg_type, mm.body, mm.created_at
    FROM public.messages mm
    WHERE mm.conversation_id = v_conv.id
      AND mm.store_id = v_store.id
      AND mm.external_mid IS DISTINCT FROM btrim(p_event_id)
    ORDER BY mm.created_at DESC, mm.id DESC
    LIMIT 15
  ) m;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'description', p.description,
        'price', p.price,
        'stock_quantity', p.stock_quantity
      )
      ORDER BY p.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_products
  FROM public.products p
  WHERE p.store_id = v_store.id
    AND p.is_active = true;

  RETURN jsonb_build_object(
    'proceed', true,
    'store', jsonb_build_object(
      'id', v_store.id,
      'name', v_store.name,
      'instagram_account_id', v_store.instagram_account_id,
      'ai_enabled', v_store.ai_enabled,
      'low_stock_threshold', v_store.low_stock_threshold
    ),
    'customer', jsonb_build_object(
      'id', v_customer.id,
      'external_id', v_customer.external_id,
      'name', v_customer.name,
      'phone', v_customer.phone,
      'address', v_customer.address,
      'intent_status', v_customer.intent_status
    ),
    'conversation', jsonb_build_object(
      'id', v_conv.id,
      'status', v_conv.status,
      'mode', v_conv.mode,
      'handoff_reason', v_conv.handoff_reason,
      'last_message_at', v_conv.last_message_at
    ),
    'recent_messages', v_recent,
    'active_products', v_products
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) FROM anon;
REVOKE ALL ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) TO service_role;

NOTIFY pgrst, 'reload schema';
