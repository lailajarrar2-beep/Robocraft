-- ============================================================================
-- Migration: 20261128154000_add_finalize_dm_reply_and_preformatted_context
-- Purpose:
--   1. Enhance public.ingest_dm_and_load_context(...) to also return
--      pre-formatted `history_text` and `catalog_text` directly from Postgres
--      so n8n needs zero JS Code nodes on the text DM critical path.
--   2. Add public.finalize_dm_reply(...) (SECURITY DEFINER, service_role only)
--      to atomically update customer CRM, insert AI reply, update conversation
--      timestamp/handoff mode, insert handoff notification, and release lock
--      in one ~10ms transaction AFTER the Instagram DM is sent.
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
  v_history_text text;
  v_catalog_text text;
  v_threshold integer;
BEGIN
  IF coalesce(btrim(p_instagram_account_id), '') = ''
     OR coalesce(btrim(p_event_id), '') = ''
     OR coalesce(btrim(p_sender_igsid), '') = '' THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'invalid_input');
  END IF;

  SELECT s.*
  INTO v_store
  FROM public.stores s
  WHERE s.instagram_account_id = btrim(p_instagram_account_id)
    AND s.is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'store_not_found');
  END IF;

  INSERT INTO public.processed_webhook_events (event_id, store_id)
  VALUES (btrim(p_event_id), v_store.id)
  ON CONFLICT (event_id) DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'duplicate_event');
  END IF;

  v_name := NULLIF(btrim(coalesce(p_sender_name, '')), '');

  INSERT INTO public.customers (store_id, channel, external_id, name)
  VALUES (v_store.id, 'instagram', btrim(p_sender_igsid), v_name)
  ON CONFLICT (store_id, channel, external_id) DO UPDATE
    SET name = COALESCE(v_name, public.customers.name)
  RETURNING * INTO v_customer;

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

  IF NOT v_store.ai_enabled OR v_conv.mode <> 'ai' THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'ai_disabled_or_human_mode');
  END IF;

  v_locked := public.acquire_customer_lock(v_store.id, v_customer.id, coalesce(p_ttl_seconds, 60));
  IF NOT coalesce(v_locked, false) THEN
    RETURN jsonb_build_object('proceed', false, 'reason', 'customer_locked');
  END IF;

  WITH recent AS (
    SELECT mm.id, mm.sender, mm.msg_type, mm.body, mm.created_at
    FROM public.messages mm
    WHERE mm.conversation_id = v_conv.id
      AND mm.store_id = v_store.id
      AND mm.external_mid IS DISTINCT FROM btrim(p_event_id)
    ORDER BY mm.created_at DESC, mm.id DESC
    LIMIT 15
  )
  SELECT
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'sender', r.sender,
          'msg_type', r.msg_type,
          'body', r.body,
          'created_at', r.created_at
        )
        ORDER BY r.created_at ASC, r.id ASC
      ),
      '[]'::jsonb
    ),
    coalesce(
      string_agg(
        CASE r.sender
          WHEN 'customer' THEN 'الزبون: '
          WHEN 'ai' THEN 'أنت (المساعد): '
          ELSE 'التاجر: '
        END || btrim(coalesce(r.body, '')),
        E'\n'
        ORDER BY r.created_at ASC, r.id ASC
      ),
      'لا توجد رسائل سابقة.'
    )
  INTO v_recent, v_history_text
  FROM recent r
  WHERE coalesce(btrim(r.body), '') <> '';

  v_threshold := coalesce(v_store.low_stock_threshold, 5);

  SELECT
    coalesce(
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
    ),
    coalesce(
      string_agg(
        '• ' || p.name
        || ' | السعر: ' || trim(to_char(p.price, 'FM999999990.##')) || ' دينار'
        || ' | availability: ' || CASE
            WHEN coalesce(p.stock_quantity, 0) <= 0 THEN 'out_of_stock'
            WHEN p.stock_quantity <= v_threshold THEN 'low_stock'
            ELSE 'available'
          END
        || ' | الوصف: ' || coalesce(NULLIF(btrim(p.description), ''), 'لا يوجد')
        || CASE
            WHEN coalesce(p.stock_quantity, 0) > 0 THEN ' | max_order_quantity_internal_only: ' || p.stock_quantity::text
            ELSE ''
          END,
        E'\n'
        ORDER BY p.name ASC
      ),
      'ما في منتجات مسجلة حاليا.'
    )
  INTO v_products, v_catalog_text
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
    'active_products', v_products,
    'history_text', v_history_text,
    'catalog_text', v_catalog_text
  );
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) FROM anon;
REVOKE ALL ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_dm_and_load_context(text, text, text, text, text, text, int) TO service_role;

CREATE OR REPLACE FUNCTION public.finalize_dm_reply(
  p_store_id uuid,
  p_customer_id uuid,
  p_conversation_id uuid,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_customer_address text DEFAULT NULL,
  p_intent_status text DEFAULT NULL,
  p_ai_reply text DEFAULT NULL,
  p_handoff boolean DEFAULT false,
  p_handoff_reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_name text;
  v_phone text;
  v_address text;
  v_reason text;
  v_reply text;
  v_unlocked boolean;
BEGIN
  IF p_store_id IS NULL OR p_customer_id IS NULL OR p_conversation_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;

  v_name := NULLIF(btrim(coalesce(p_customer_name, '')), '');
  v_phone := NULLIF(btrim(coalesce(p_customer_phone, '')), '');
  v_address := NULLIF(btrim(coalesce(p_customer_address, '')), '');
  v_reason := NULLIF(btrim(coalesce(p_handoff_reason, '')), '');
  v_reply := NULLIF(btrim(coalesce(p_ai_reply, '')), '');

  UPDATE public.customers
  SET
    name = COALESCE(v_name, name),
    phone = COALESCE(v_phone, phone),
    address = COALESCE(v_address, address),
    intent_status = CASE
      WHEN p_intent_status IN ('browsing', 'interested', 'ready_to_buy', 'ordered') THEN p_intent_status
      ELSE intent_status
    END
  WHERE id = p_customer_id
    AND store_id = p_store_id;

  IF v_reply IS NOT NULL THEN
    INSERT INTO public.messages (store_id, conversation_id, sender, msg_type, body)
    VALUES (p_store_id, p_conversation_id, 'ai', 'text', v_reply);
  END IF;

  UPDATE public.conversations
  SET
    last_message_at = pg_catalog.now(),
    mode = CASE WHEN coalesce(p_handoff, false) THEN 'human' ELSE mode END,
    handoff_reason = CASE
      WHEN coalesce(p_handoff, false) THEN COALESCE(v_reason, 'customer_requested_or_complex')
      ELSE handoff_reason
    END
  WHERE id = p_conversation_id
    AND store_id = p_store_id;

  IF coalesce(p_handoff, false) THEN
    INSERT INTO public.notifications (store_id, type, payload)
    VALUES (
      p_store_id,
      'handoff',
      jsonb_build_object(
        'conversation_id', p_conversation_id,
        'customer_id', p_customer_id,
        'reason', COALESCE(v_reason, 'customer_requested_or_complex')
      )
    );
  END IF;

  v_unlocked := public.release_customer_lock(p_store_id, p_customer_id);

  RETURN jsonb_build_object(
    'ok', true,
    'lock_released', coalesce(v_unlocked, false),
    'handoff', coalesce(p_handoff, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.finalize_dm_reply(uuid, uuid, uuid, text, text, text, text, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.finalize_dm_reply(uuid, uuid, uuid, text, text, text, text, text, boolean, text) FROM anon;
REVOKE ALL ON FUNCTION public.finalize_dm_reply(uuid, uuid, uuid, text, text, text, text, text, boolean, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_dm_reply(uuid, uuid, uuid, text, text, text, text, text, boolean, text) TO service_role;

NOTIFY pgrst, 'reload schema';
