-- ============================================================================
-- Migration: 20261129133500_add_get_recent_conversation_messages_rpc
-- Purpose:
--   Lightweight service_role-only RPC called right after a 1-second debounce
--   wait in n8n so rapid back-to-back customer DMs ("بدي أطلب" + "سماعة")
--   are batched together into `batched_customer_text` + refreshed `history_text`
--   before invoking the AI agent.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_recent_conversation_messages(
  p_store_id uuid,
  p_conversation_id uuid,
  p_limit int DEFAULT 15
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_last_non_customer_at timestamptz;
  v_batched_text text;
  v_history_text text;
  v_batched_count int;
  v_tail_ids uuid[];
BEGIN
  IF p_store_id IS NULL OR p_conversation_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'batched_customer_text', '',
      'history_text', 'لا توجد رسائل سابقة.',
      'batched_count', 0
    );
  END IF;

  SELECT max(m.created_at)
  INTO v_last_non_customer_at
  FROM public.messages m
  WHERE m.store_id = p_store_id
    AND m.conversation_id = p_conversation_id
    AND m.sender <> 'customer';

  WITH tail_msgs AS (
    SELECT m.id, m.body, m.created_at
    FROM public.messages m
    WHERE m.store_id = p_store_id
      AND m.conversation_id = p_conversation_id
      AND m.sender = 'customer'
      AND (v_last_non_customer_at IS NULL OR m.created_at >= v_last_non_customer_at)
      AND coalesce(btrim(m.body), '') <> ''
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 5
  )
  SELECT
    coalesce(string_agg(btrim(t.body), E'\n' ORDER BY t.created_at ASC, t.id ASC), ''),
    count(*)::int,
    coalesce(array_agg(t.id), ARRAY[]::uuid[])
  INTO v_batched_text, v_batched_count, v_tail_ids
  FROM tail_msgs t;

  WITH prior_msgs AS (
    SELECT m.id, m.sender, m.body, m.created_at
    FROM public.messages m
    WHERE m.store_id = p_store_id
      AND m.conversation_id = p_conversation_id
      AND NOT (m.id = ANY(v_tail_ids))
      AND coalesce(btrim(m.body), '') <> ''
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT greatest(coalesce(p_limit, 15), 1)
  )
  SELECT
    coalesce(
      string_agg(
        CASE p.sender
          WHEN 'customer' THEN 'الزبون: '
          WHEN 'ai' THEN 'أنت (المساعد): '
          ELSE 'التاجر: '
        END || btrim(p.body),
        E'\n'
        ORDER BY p.created_at ASC, p.id ASC
      ),
      'لا توجد رسائل سابقة.'
    )
  INTO v_history_text
  FROM prior_msgs p;

  RETURN jsonb_build_object(
    'ok', true,
    'batched_customer_text', v_batched_text,
    'history_text', v_history_text,
    'batched_count', coalesce(v_batched_count, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_recent_conversation_messages(uuid, uuid, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_recent_conversation_messages(uuid, uuid, int) FROM anon;
REVOKE ALL ON FUNCTION public.get_recent_conversation_messages(uuid, uuid, int) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_recent_conversation_messages(uuid, uuid, int) TO service_role;

NOTIFY pgrst, 'reload schema';
