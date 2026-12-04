import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import type { OrderAlert } from "../types";

export function useOrderAlerts() {
  const [alerts, setAlerts] = useState<OrderAlert[]>([]);

  useEffect(() => {
    let active = true;

    async function loadNotifications() {
      const { data, error } = await supabase
        .from("notifications")
        .select("id, type, payload, is_read, created_at")
        .order("created_at", { ascending: false })
        .limit(15);

      if (!error && data && active) {
        const mapped: OrderAlert[] = data.map((row) => {
          const payload = (row.payload ?? {}) as Record<string, unknown>;
          const type =
            row.type === "low_stock"
              ? "low_stock"
              : row.type === "handoff"
                ? "handoff"
                : "new_order";

          const title =
            type === "low_stock"
              ? `مخزون منخفض: ${String(payload.product_name ?? "منتج")}`
              : type === "handoff"
                ? `محادثة تحتاج تدخل: ${String(payload.customer_name ?? "عميل")}`
                : `طلب جديد ${payload.order_number ? `#ORD-${payload.order_number}` : ""}`.trim();

          const subtitle =
            type === "low_stock"
              ? `المتبقي ${String(payload.stock_quantity ?? 0)} قطع`
              : payload.total !== undefined
                ? `${Number(payload.total).toFixed(2)} د.أ`
                : new Date(String(row.created_at)).toLocaleTimeString("ar-JO", {
                    hour: "2-digit",
                    minute: "2-digit",
                  });

          return {
            id: String(row.id),
            type,
            title,
            subtitle,
            unread: !row.is_read,
            createdAt: String(row.created_at),
          };
        });
        setAlerts(mapped);
      }
    }

    void loadNotifications();

    const channel = supabase
      .channel("matjari-order-alerts")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            type?: string;
            payload?: Record<string, unknown>;
            is_read?: boolean;
            created_at?: string;
          };
          const meta = row.payload ?? {};
          const type =
            row.type === "low_stock"
              ? "low_stock"
              : row.type === "handoff"
                ? "handoff"
                : "new_order";
          const title =
            type === "low_stock"
              ? `مخزون منخفض: ${String(meta.product_name ?? "منتج")}`
              : type === "handoff"
                ? `محادثة تحتاج تدخل: ${String(meta.customer_name ?? "عميل")}`
                : `طلب جديد ${meta.order_number ? `#ORD-${meta.order_number}` : ""}`.trim();
          const subtitle =
            type === "low_stock"
              ? `المتبقي ${String(meta.stock_quantity ?? 0)} قطع`
              : meta.total !== undefined
                ? `${Number(meta.total).toFixed(2)} د.أ • الآن`
                : "الآن";

          setAlerts((prev) => [
            {
              id: row.id ?? `notif-${Date.now()}`,
              type,
              title,
              subtitle,
              unread: !row.is_read,
              createdAt: row.created_at ?? new Date().toISOString(),
            },
            ...prev.slice(0, 14),
          ]);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "orders",
        },
        (payload) => {
          const record = payload.new as {
            id?: string;
            order_number?: number;
            total?: number;
            created_at?: string;
          };

          const orderLabel = record.order_number
            ? `#ORD-${record.order_number}`
            : "جديد";
          const totalNum = Number(record.total ?? 0);

          const nextAlert: OrderAlert = {
            id: record.id ?? `rt-${Date.now()}`,
            type: "new_order",
            title: `طلب جديد من إنستغرام ${orderLabel}`,
            subtitle: `${totalNum.toFixed(2)} د.أ • الآن`,
            unread: true,
            createdAt: record.created_at ?? new Date().toISOString(),
          };

          setAlerts((prev) => [nextAlert, ...prev.slice(0, 14)]);
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  const unreadCount = useMemo(
    () => alerts.filter((alert) => alert.unread).length,
    [alerts]
  );

  const markAllRead = useCallback(async () => {
    setAlerts((prev) => prev.map((a) => ({ ...a, unread: false })));
    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("is_read", false);
  }, []);

  const pushAlert = useCallback((alert: Omit<OrderAlert, "id" | "createdAt">) => {
    setAlerts((prev) => [
      {
        ...alert,
        id: `local-${Date.now()}`,
        createdAt: new Date().toISOString(),
      },
      ...prev.slice(0, 14),
    ]);
  }, []);

  return {
    alerts,
    unreadCount,
    markAllRead,
    pushAlert,
  };
}
