import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "../components/AuthContext";
import {
  computeCityBreakdown,
  computeFinancialMetrics,
  computeWeeklySeries,
} from "../utils/analytics";
import type {
  Conversation,
  ConversationMode,
  FinancialMetrics,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  ProductCategory,
  ReportTimeframe,
} from "../types";

export interface ProductDraft {
  name: string;
  subtitle: string;
  category: ProductCategory;
  price: number;
  costPrice: number;
  competitorPrice?: number | null;
  competitorName?: string | null;
  stockQuantity: number;
  botActive: boolean;
  imageUrl?: string;
}

export interface ManualOrderDraft {
  customerName: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  paymentMethod: PaymentMethod;
  productId: string;
  quantity: number;
}

interface StoreDataContextValue {
  storeId: string | null;
  products: Product[];
  orders: Order[];
  conversations: Conversation[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  metrics: FinancialMetrics;
  weeklySeries: ReturnType<typeof computeWeeklySeries>;
  getMetricsForTimeframe: (timeframe: ReportTimeframe) => FinancialMetrics;
  getCityBreakdown: (
    timeframe: ReportTimeframe
  ) => ReturnType<typeof computeCityBreakdown>;
  addProduct: (draft: ProductDraft) => Promise<void>;
  updateProduct: (id: string, patch: Partial<Product>) => Promise<void>;
  adjustStock: (id: string, delta: number) => Promise<void>;
  toggleProductBot: (id: string) => Promise<void>;
  confirmOrder: (orderId: string) => Promise<void>;
  cancelOrder: (orderId: string) => Promise<void>;
  createManualOrder: (draft: ManualOrderDraft) => void;
  createOrderFromConversation: (conversationId: string) => Order | null;
  toggleConversationMode: (
    conversationId: string,
    mode: ConversationMode
  ) => Promise<void>;
  sendManualMessage: (conversationId: string, body: string) => Promise<void>;
}

const StoreDataContext = createContext<StoreDataContextValue | undefined>(
  undefined
);

const ARABIC_DAYS: Order["dayOfWeek"][] = [
  "أحد",
  "إثنين",
  "ثلاثاء",
  "أربعاء",
  "خميس",
  "جمعة",
  "سبت",
];

function formatArabicDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("ar-JO", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatArabicTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("ar-JO", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getArabicDayOfWeek(iso: string): Order["dayOfWeek"] {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "خميس";
  return ARABIC_DAYS[d.getDay()] ?? "خميس";
}

function extractCity(address: string | null | undefined): string {
  if (!address) return "غير محدد";
  const parts = address.split(/[—\-,]/);
  return parts[0]?.trim() || "غير محدد";
}

export function StoreDataProvider({ children }: { children: ReactNode }) {
  const { session, user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const isAuthenticated = Boolean(session && userId);

  const [storeId, setStoreId] = useState<string | null>(null);
  const [lowStockThreshold, setLowStockThreshold] = useState<number>(5);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const resetStoreState = useCallback(() => {
    setStoreId(null);
    setLowStockThreshold(5);
    setProducts([]);
    setOrders([]);
    setConversations([]);
    setError(null);
    setLoading(false);
  }, []);

  const loadAllFromSupabase = useCallback(async () => {
    if (!isAuthenticated) {
      resetStoreState();
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const [storeRes, productsRes, ordersRes, convsRes] = await Promise.all([
        supabase
          .from("stores")
          .select("id, low_stock_threshold")
          .limit(1)
          .maybeSingle(),
        supabase
          .from("products")
          .select(
            "id, name, description, price, cost_price, competitor_price, competitor_name, stock_quantity, is_active, created_at, product_images ( image_path, is_primary )"
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("orders")
          .select(
            `
            id,
            order_number,
            status,
            total,
            created_at,
            customers ( name, phone, address ),
            order_items (
              id,
              product_id,
              quantity,
              unit_price,
              unit_cost,
              products ( name, cost_price )
            )
          `
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("conversations")
          .select(
            `
            id,
            mode,
            status,
            last_message_at,
            created_at,
            customers ( name, external_id, phone, address ),
            messages ( id, sender, body, created_at )
          `
          )
          .order("last_message_at", { ascending: false }),
      ]);

      if (storeRes.data) {
        setStoreId(String(storeRes.data.id));
        setLowStockThreshold(Number(storeRes.data.low_stock_threshold ?? 5));
      }
      const resolvedThreshold = Number(
        storeRes.data?.low_stock_threshold ?? 5
      );

      if (productsRes.error || ordersRes.error || convsRes.error) {
        const firstErr =
          productsRes.error?.message ||
          ordersRes.error?.message ||
          convsRes.error?.message ||
          "تعذّر تحميل بيانات المتجر من قاعدة البيانات.";
        setError(firstErr);
        setProducts([]);
        setOrders([]);
        setConversations([]);
        return;
      }

      // 1. Map live products
      const mappedProducts: Product[] = (productsRes.data ?? []).map((row) => {
        const rawImgs = Array.isArray(row.product_images)
          ? (row.product_images as Array<{
              image_path?: string | null;
              is_primary?: boolean | null;
            }>)
          : [];
        const primaryImg =
          rawImgs.find((img) => img.is_primary && img.image_path) ??
          rawImgs.find((img) => img.image_path);
        const rawImagePath = primaryImg?.image_path
          ? String(primaryImg.image_path).trim()
          : "";
        const resolvedImageUrl =
          rawImagePath && /^(https?:\/\/|\/)/i.test(rawImagePath)
            ? rawImagePath
            : "";

        return {
          id: String(row.id),
          name: String(row.name ?? ""),
          subtitle: row.description ? String(row.description) : "",
          category: "عطور" as ProductCategory,
          price: Number(row.price ?? 0),
          costPrice: Number(row.cost_price ?? 0),
          competitorPrice:
            row.competitor_price !== null && row.competitor_price !== undefined
              ? Number(row.competitor_price)
              : null,
          competitorName: row.competitor_name
            ? String(row.competitor_name)
            : null,
          stockQuantity: Number(row.stock_quantity ?? 0),
          lowStockThreshold: resolvedThreshold,
          botActive: Boolean(row.is_active ?? true),
          imageUrl: resolvedImageUrl,
          createdAt: String(row.created_at ?? new Date().toISOString()),
        };
      });

      // 2. Map live orders
      const mappedOrders: Order[] = (ordersRes.data ?? []).map((row) => {
        const customer = Array.isArray(row.customers)
          ? row.customers[0]
          : (row.customers as {
              name?: string | null;
              phone?: string | null;
              address?: string | null;
            } | null);

        const rawItems = Array.isArray(row.order_items) ? row.order_items : [];
        const items = rawItems.map((it) => {
          const prod = Array.isArray(it.products)
            ? it.products[0]
            : (it.products as {
                name?: string | null;
                cost_price?: number | null;
              } | null);
          return {
            id: String(it.id),
            productId: String(it.product_id),
            productName: prod?.name ? String(prod.name) : "منتج",
            quantity: Number(it.quantity ?? 1),
            unitPrice: Number(it.unit_price ?? 0),
            unitCost:
              Number(it.unit_cost ?? 0) > 0
                ? Number(it.unit_cost)
                : Number(prod?.cost_price ?? 0),
            imageUrl: "",
          };
        });

        const createdAt = String(row.created_at ?? new Date().toISOString());
        const address = customer?.address ? String(customer.address) : "";

        return {
          id: String(row.id),
          orderNumber: `ORD-${row.order_number ?? "0"}`,
          customerName: customer?.name ? String(customer.name) : "عميل إنستغرام",
          customerPhone: customer?.phone ? String(customer.phone) : "—",
          customerCity: extractCity(address),
          customerAddress: address || "—",
          status: (row.status as OrderStatus) ?? "pending",
          paymentMethod: "cod" as PaymentMethod,
          deliveryFee: 0,
          source: "instagram_dm" as const,
          createdAt,
          displayDate: formatArabicDate(createdAt),
          displayTime: formatArabicTime(createdAt),
          dayOfWeek: getArabicDayOfWeek(createdAt),
          items,
        };
      });

      // 3. Map live conversations
      const tones: Conversation["avatarTone"][] = [
        "emerald",
        "sky",
        "coral",
        "amber",
      ];
      const mappedConversations: Conversation[] = (convsRes.data ?? []).map(
        (row, idx) => {
          const customer = Array.isArray(row.customers)
            ? row.customers[0]
            : (row.customers as {
                name?: string | null;
                external_id?: string | null;
                phone?: string | null;
                address?: string | null;
              } | null);

          const rawMsgs = Array.isArray(row.messages) ? row.messages : [];
          const sortedMsgs = [...rawMsgs].sort((a, b) =>
            String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))
          );

          const messages = sortedMsgs.map((m) => ({
            id: String(m.id),
            sender: (m.sender as "customer" | "ai" | "human") ?? "customer",
            body: m.body ? String(m.body) : "",
            timestamp: formatArabicTime(String(m.created_at ?? "")),
          }));

          const lastMsg = messages[messages.length - 1];
          const customerName = customer?.name
            ? String(customer.name)
            : "عميل إنستغرام";
          const address = customer?.address ? String(customer.address) : "";

          return {
            id: String(row.id),
            customerName,
            instagramHandle: customer?.external_id
              ? `@${customer.external_id}`
              : "@instagram",
            customerPhone: customer?.phone ? String(customer.phone) : "—",
            customerCity: extractCity(address),
            customerAddress: address || "—",
            avatarLetter: customerName.charAt(0) || "ع",
            avatarTone: tones[idx % tones.length],
            lastMessage: lastMsg?.body || "لا توجد رسائل بعد",
            lastTime: row.last_message_at
              ? formatArabicTime(String(row.last_message_at))
              : "—",
            mode: (row.mode as ConversationMode) === "human" ? "human" : "ai",
            unread: false,
            messages,
            extractedCart: [],
            deliveryFee: 0,
          };
        }
      );

      setProducts(mappedProducts);
      setOrders(mappedOrders);
      setConversations(mappedConversations);
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "حدث خطأ غير متوقع أثناء الاتصال بقاعدة البيانات."
      );
      setProducts([]);
      setOrders([]);
      setConversations([]);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, resetStoreState]);

  useEffect(() => {
    if (authLoading) {
      setLoading(true);
      setError(null);
      return;
    }

    if (!isAuthenticated || !userId) {
      resetStoreState();
      return;
    }

    void loadAllFromSupabase();
  }, [authLoading, isAuthenticated, userId, loadAllFromSupabase, resetStoreState]);

  const addProduct = useCallback(
    async (draft: ProductDraft) => {
      let resolvedStoreId = storeId;
      if (!resolvedStoreId) {
        const { data: rpcStoreId } = await supabase.rpc("get_my_store_id");
        if (rpcStoreId) {
          resolvedStoreId = String(rpcStoreId);
          setStoreId(resolvedStoreId);
        }
      }

      if (!resolvedStoreId) {
        setError("تعذّر تحديد معرف المتجر لإضافة المنتج.");
        return;
      }

      const { data, error: insertErr } = await supabase
        .from("products")
        .insert({
          store_id: resolvedStoreId,
          name: draft.name.trim(),
          description: draft.subtitle.trim() || null,
          price: Number(draft.price),
          cost_price: Number(draft.costPrice),
          competitor_price:
            draft.competitorPrice !== null &&
            draft.competitorPrice !== undefined &&
            Number.isFinite(draft.competitorPrice)
              ? Number(draft.competitorPrice)
              : null,
          competitor_name: draft.competitorName?.trim() || null,
          stock_quantity: Math.max(0, Math.round(draft.stockQuantity)),
          is_active: draft.botActive,
        })
        .select(
          "id, name, description, price, cost_price, competitor_price, competitor_name, stock_quantity, is_active, created_at"
        )
        .single();

      if (insertErr) {
        setError(insertErr.message);
        return;
      }

      if (data) {
        const created: Product = {
          id: String(data.id),
          name: String(data.name),
          subtitle: data.description ? String(data.description) : "",
          category: draft.category,
          price: Number(data.price ?? 0),
          costPrice: Number(data.cost_price ?? 0),
          competitorPrice:
            data.competitor_price !== null &&
            data.competitor_price !== undefined
              ? Number(data.competitor_price)
              : null,
          competitorName: data.competitor_name
            ? String(data.competitor_name)
            : null,
          stockQuantity: Number(data.stock_quantity ?? 0),
          lowStockThreshold,
          botActive: Boolean(data.is_active ?? true),
          imageUrl: "",
          createdAt: String(data.created_at ?? new Date().toISOString()),
        };
        setProducts((prev) => [created, ...prev]);
      }
    },
    [lowStockThreshold, storeId]
  );

  const updateProduct = useCallback(
    async (id: string, patch: Partial<Product>) => {
      const dbPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) dbPatch.name = patch.name;
      if (patch.subtitle !== undefined) dbPatch.description = patch.subtitle;
      if (patch.price !== undefined) dbPatch.price = patch.price;
      if (patch.costPrice !== undefined) dbPatch.cost_price = patch.costPrice;
      if (patch.competitorPrice !== undefined)
        dbPatch.competitor_price = patch.competitorPrice;
      if (patch.competitorName !== undefined)
        dbPatch.competitor_name = patch.competitorName
          ? patch.competitorName.trim()
          : null;
      if (patch.stockQuantity !== undefined)
        dbPatch.stock_quantity = patch.stockQuantity;
      if (patch.botActive !== undefined) dbPatch.is_active = patch.botActive;

      const { error: updateErr } = await supabase
        .from("products")
        .update(dbPatch)
        .eq("id", id);

      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...patch } : p))
      );
    },
    []
  );

  const adjustStock = useCallback(
    async (id: string, delta: number) => {
      const target = products.find((p) => p.id === id);
      if (!target) return;
      const nextQty = Math.max(0, target.stockQuantity + delta);

      const { error: updateErr } = await supabase
        .from("products")
        .update({ stock_quantity: nextQty })
        .eq("id", id);

      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, stockQuantity: nextQty } : p))
      );
    },
    [products]
  );

  const toggleProductBot = useCallback(
    async (id: string) => {
      const target = products.find((p) => p.id === id);
      if (!target) return;
      const nextActive = !target.botActive;

      const { error: updateErr } = await supabase
        .from("products")
        .update({ is_active: nextActive })
        .eq("id", id);

      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, botActive: nextActive } : p))
      );
    },
    [products]
  );

  const confirmOrder = useCallback(async (orderId: string) => {
    const { error: rpcErr } = await supabase.rpc("approve_order", {
      p_order_id: orderId,
    });
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId ? { ...o, status: "confirmed" as OrderStatus } : o
      )
    );
  }, []);

  const cancelOrder = useCallback(async (orderId: string) => {
    const { error: rpcErr } = await supabase.rpc(
      "cancel_order_and_restore_stock",
      { p_order_id: orderId }
    );
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId ? { ...o, status: "cancelled" as OrderStatus } : o
      )
    );
  }, []);

  const createManualOrder = useCallback(
    (draft: ManualOrderDraft) => {
      const product = products.find((p) => p.id === draft.productId);
      if (!product) return;

      const qty = Math.max(1, Math.round(draft.quantity));
      const nowIso = new Date().toISOString();

      const newOrder: Order = {
        id: `local-${Date.now()}`,
        orderNumber: `ORD-${orders.length + 1}`,
        customerName: draft.customerName.trim(),
        customerPhone: draft.customerPhone.trim(),
        customerCity: draft.customerCity,
        customerAddress: `${draft.customerCity} — ${draft.customerAddress.trim()}`,
        status: "pending",
        paymentMethod: draft.paymentMethod,
        deliveryFee: 0,
        source: "manual",
        createdAt: nowIso,
        displayDate: formatArabicDate(nowIso),
        displayTime: formatArabicTime(nowIso),
        dayOfWeek: getArabicDayOfWeek(nowIso),
        items: [
          {
            id: `oi-${Date.now()}`,
            productId: product.id,
            productName: product.name,
            quantity: qty,
            unitPrice: product.price,
            unitCost: product.costPrice,
            imageUrl: "",
          },
        ],
      };

      setOrders((prev) => [newOrder, ...prev]);
    },
    [orders.length, products]
  );

  const createOrderFromConversation = useCallback(
    (_conversationId: string): Order | null => {
      return null;
    },
    []
  );

  const toggleConversationMode = useCallback(
    async (conversationId: string, mode: ConversationMode) => {
      const { error: updateErr } = await supabase
        .from("conversations")
        .update({ mode })
        .eq("id", conversationId);

      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, mode } : c))
      );
    },
    []
  );

  const sendManualMessage = useCallback(
    async (conversationId: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) return;

      const nowIso = new Date().toISOString();
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                mode: "human",
                lastMessage: trimmed,
                lastTime: formatArabicTime(nowIso),
                messages: [
                  ...c.messages,
                  {
                    id: `m-${Date.now()}`,
                    sender: "human",
                    body: trimmed,
                    timestamp: formatArabicTime(nowIso),
                  },
                ],
              }
            : c
        )
      );
    },
    []
  );

  const metrics = useMemo(
    () => computeFinancialMetrics(orders, products, conversations, "month"),
    [orders, products, conversations]
  );

  const weeklySeries = useMemo(
    () => computeWeeklySeries(orders, products),
    [orders, products]
  );

  const getMetricsForTimeframe = useCallback(
    (timeframe: ReportTimeframe) =>
      computeFinancialMetrics(orders, products, conversations, timeframe),
    [orders, products, conversations]
  );

  const getCityBreakdown = useCallback(
    (timeframe: ReportTimeframe) =>
      computeCityBreakdown(orders, products, timeframe),
    [orders, products]
  );

  const value = useMemo<StoreDataContextValue>(
    () => ({
      storeId,
      products,
      orders,
      conversations,
      loading,
      error,
      refresh: loadAllFromSupabase,
      metrics,
      weeklySeries,
      getMetricsForTimeframe,
      getCityBreakdown,
      addProduct,
      updateProduct,
      adjustStock,
      toggleProductBot,
      confirmOrder,
      cancelOrder,
      createManualOrder,
      createOrderFromConversation,
      toggleConversationMode,
      sendManualMessage,
    }),
    [
      storeId,
      products,
      orders,
      conversations,
      loading,
      error,
      loadAllFromSupabase,
      metrics,
      weeklySeries,
      getMetricsForTimeframe,
      getCityBreakdown,
      addProduct,
      updateProduct,
      adjustStock,
      toggleProductBot,
      confirmOrder,
      cancelOrder,
      createManualOrder,
      createOrderFromConversation,
      toggleConversationMode,
      sendManualMessage,
    ]
  );

  return (
    <StoreDataContext.Provider value={value}>
      {children}
    </StoreDataContext.Provider>
  );
}

export function useStoreData(): StoreDataContextValue {
  const ctx = useContext(StoreDataContext);
  if (!ctx) {
    throw new Error("useStoreData must be used within StoreDataProvider");
  }
  return ctx;
}
