-- ============================================================================
-- Migration: add_ai_advisor_snapshot_and_insights
-- Purpose:
--   1. Create public.daily_insights table with store-scoped RLS for AI Financial
--      & Marketing daily advice caching.
--   2. Create read-only public.get_store_financial_snapshot(p_store_id uuid)
--      returning exact PostgreSQL-calculated financial metrics for zero-math AI.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.daily_insights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  insight_date date NOT NULL DEFAULT CURRENT_DATE,
  financial_tip text,
  marketing_tip text,
  alert_tip text,
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_insights_store_date_unique UNIQUE (store_id, insight_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_insights_store_date
  ON public.daily_insights (store_id, insight_date DESC);

ALTER TABLE public.daily_insights ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON TABLE public.daily_insights TO authenticated;
GRANT ALL ON TABLE public.daily_insights TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'daily_insights'
      AND policyname = 'daily_insights_store_isolation'
  ) THEN
    CREATE POLICY daily_insights_store_isolation
      ON public.daily_insights
      FOR ALL
      TO authenticated
      USING (store_id = (SELECT public.get_my_store_id()))
      WITH CHECK (store_id = (SELECT public.get_my_store_id()));
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.get_store_financial_snapshot(
  p_store_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_my_store_id uuid;
  v_is_service boolean;
  v_threshold integer;
  v_total_revenue numeric(12,2) := 0;
  v_total_cogs numeric(12,2) := 0;
  v_net_profit numeric(12,2) := 0;
  v_profit_margin_pct numeric(6,2) := 0;
  v_orders_count integer := 0;
  v_confirmed_orders_count integer := 0;
  v_cancelled_orders_count integer := 0;
  v_avg_order_value numeric(12,2) := 0;
  v_today_revenue numeric(12,2) := 0;
  v_today_cogs numeric(12,2) := 0;
  v_today_profit numeric(12,2) := 0;
  v_today_orders_count integer := 0;
  v_top_profitable_products jsonb := '[]'::jsonb;
  v_low_stock_products jsonb := '[]'::jsonb;
  v_sales_by_city jsonb := '[]'::jsonb;
BEGIN
  IF p_store_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_store_id is required' USING ERRCODE = 'P0001';
  END IF;

  v_my_store_id := public.get_my_store_id();
  v_is_service := (auth.role() = 'service_role' OR current_user IN ('service_role', 'postgres'));

  IF NOT v_is_service AND (v_my_store_id IS NULL OR v_my_store_id <> p_store_id) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: cannot access another store financial snapshot' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(s.low_stock_threshold, 5)
  INTO v_threshold
  FROM public.stores s
  WHERE s.id = p_store_id;

  v_threshold := COALESCE(v_threshold, 5);

  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE o.status IN ('confirmed', 'shipped', 'delivered'))::integer,
    COUNT(*) FILTER (WHERE o.status = 'cancelled')::integer,
    COUNT(*) FILTER (
      WHERE o.status <> 'cancelled'
        AND o.created_at::date = CURRENT_DATE
    )::integer
  INTO
    v_orders_count,
    v_confirmed_orders_count,
    v_cancelled_orders_count,
    v_today_orders_count
  FROM public.orders o
  WHERE o.store_id = p_store_id;

  SELECT
    COALESCE(ROUND(SUM(oi.unit_price * oi.quantity)::numeric, 2), 0),
    COALESCE(ROUND(SUM(
      CASE
        WHEN COALESCE(oi.unit_cost, 0) > 0 THEN oi.unit_cost
        ELSE COALESCE(p.cost_price, 0)
      END * oi.quantity
    )::numeric, 2), 0),
    COALESCE(ROUND(SUM(
      CASE
        WHEN o.created_at::date = CURRENT_DATE THEN oi.unit_price * oi.quantity
        ELSE 0
      END
    )::numeric, 2), 0),
    COALESCE(ROUND(SUM(
      CASE
        WHEN o.created_at::date = CURRENT_DATE THEN
          (CASE
            WHEN COALESCE(oi.unit_cost, 0) > 0 THEN oi.unit_cost
            ELSE COALESCE(p.cost_price, 0)
          END) * oi.quantity
        ELSE 0
      END
    )::numeric, 2), 0)
  INTO
    v_total_revenue,
    v_total_cogs,
    v_today_revenue,
    v_today_cogs
  FROM public.order_items oi
  JOIN public.orders o
    ON o.id = oi.order_id AND o.store_id = oi.store_id
  LEFT JOIN public.products p
    ON p.id = oi.product_id AND p.store_id = oi.store_id
  WHERE oi.store_id = p_store_id
    AND o.status <> 'cancelled';

  v_net_profit := GREATEST(0, ROUND((v_total_revenue - v_total_cogs)::numeric, 2));
  v_today_profit := GREATEST(0, ROUND((v_today_revenue - v_today_cogs)::numeric, 2));

  IF v_total_revenue > 0 THEN
    v_profit_margin_pct := ROUND(((v_net_profit / v_total_revenue) * 100)::numeric, 2);
  END IF;

  IF (v_orders_count - v_cancelled_orders_count) > 0 THEN
    v_avg_order_value := ROUND(
      (v_total_revenue / (v_orders_count - v_cancelled_orders_count))::numeric,
      2
    );
  END IF;

  SELECT COALESCE(
    jsonb_agg(row_to_json(t)::jsonb),
    '[]'::jsonb
  )
  INTO v_top_profitable_products
  FROM (
    SELECT
      p.id,
      p.name,
      ROUND(p.price::numeric, 2) AS selling_price,
      ROUND(COALESCE(p.cost_price, 0)::numeric, 2) AS cost_price,
      ROUND((p.price - COALESCE(p.cost_price, 0))::numeric, 2) AS unit_profit,
      COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN oi.quantity ELSE 0 END), 0)::integer AS units_sold,
      COALESCE(ROUND(SUM(
        CASE
          WHEN o.status <> 'cancelled' THEN
            (oi.unit_price - CASE WHEN COALESCE(oi.unit_cost, 0) > 0 THEN oi.unit_cost ELSE COALESCE(p.cost_price, 0) END) * oi.quantity
          ELSE 0
        END
      )::numeric, 2), 0) AS total_profit
    FROM public.products p
    LEFT JOIN public.order_items oi
      ON oi.product_id = p.id AND oi.store_id = p.store_id
    LEFT JOIN public.orders o
      ON o.id = oi.order_id AND o.store_id = oi.store_id
    WHERE p.store_id = p_store_id
    GROUP BY p.id, p.name, p.price, p.cost_price
    ORDER BY total_profit DESC, unit_profit DESC
    LIMIT 5
  ) t;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'stock_quantity', p.stock_quantity,
        'price', ROUND(p.price::numeric, 2),
        'cost_price', ROUND(COALESCE(p.cost_price, 0)::numeric, 2)
      )
      ORDER BY p.stock_quantity ASC, p.name ASC
    ),
    '[]'::jsonb
  )
  INTO v_low_stock_products
  FROM public.products p
  WHERE p.store_id = p_store_id
    AND p.stock_quantity <= v_threshold;

  SELECT COALESCE(
    jsonb_agg(row_to_json(c_agg)::jsonb),
    '[]'::jsonb
  )
  INTO v_sales_by_city
  FROM (
    SELECT
      COALESCE(NULLIF(BTRIM(SPLIT_PART(COALESCE(c.address, ''), '—', 1)), ''), 'غير محدد') AS city,
      COUNT(DISTINCT o.id)::integer AS orders_count,
      COALESCE(ROUND(SUM(oi.unit_price * oi.quantity)::numeric, 2), 0) AS revenue
    FROM public.orders o
    LEFT JOIN public.customers c
      ON c.id = o.customer_id AND c.store_id = o.store_id
    LEFT JOIN public.order_items oi
      ON oi.order_id = o.id AND oi.store_id = o.store_id
    WHERE o.store_id = p_store_id
      AND o.status <> 'cancelled'
    GROUP BY 1
    ORDER BY revenue DESC
  ) c_agg;

  RETURN jsonb_build_object(
    'store_id', p_store_id,
    'generated_at', now(),
    'total_revenue', v_total_revenue,
    'total_cogs', v_total_cogs,
    'net_profit', v_net_profit,
    'profit_margin_pct', v_profit_margin_pct,
    'orders_count', v_orders_count,
    'confirmed_orders_count', v_confirmed_orders_count,
    'cancelled_orders_count', v_cancelled_orders_count,
    'avg_order_value', v_avg_order_value,
    'today_revenue', v_today_revenue,
    'today_profit', v_today_profit,
    'today_orders_count', v_today_orders_count,
    'top_profitable_products', v_top_profitable_products,
    'low_stock_products', v_low_stock_products,
    'sales_by_city', v_sales_by_city
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_store_financial_snapshot(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_store_financial_snapshot(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_store_financial_snapshot(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_store_financial_snapshot(uuid) TO service_role;
