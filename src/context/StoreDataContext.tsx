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
import { showForegroundNotificationIfNoWebPush } from "../utils/desktopNotifications";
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
  customerId?: string;
  conversationId?: string | null;
  customerName: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  paymentMethod: PaymentMethod;
  productId: string;
  quantity: number;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

interface StoreDataContextValue {
  storeId: string | null;
  storeName: string;
  notificationEmail: string;
  emailNotificationsEnabled: boolean;
  categories: string[];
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
  addCategory: (category: string) => Promise<ActionResult>;
  deleteCategory: (category: string) => Promise<ActionResult>;
  updateEmailSettings: (
    email: string,
    enabled: boolean
  ) => Promise<ActionResult>;
  sendTestOrderEmail: (overrideEmail?: string) => Promise<ActionResult>;
  confirmOrder: (orderId: string) => Promise<ActionResult>;
  cancelOrder: (orderId: string) => Promise<ActionResult>;
  createManualOrder: (draft: ManualOrderDraft) => Promise<ActionResult>;
  createOrderFromConversation: (conversationId: string) => Order | null;
  toggleConversationMode: (
    conversationId: string,
    mode: ConversationMode
  ) => Promise<ActionResult>;
  sendManualMessage: (
    conversationId: string,
    body: string
  ) => Promise<ActionResult>;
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

function sanitizeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || /^data:/i.test(trimmed) || trimmed.length > 2048) {
    return null;
  }
  if (/^(https?:\/\/|\/)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

const AVATAR_TONES: Conversation["avatarTone"][] = [
  "emerald",
  "sky",
  "coral",
  "amber",
];

function sortConversationsByRecent(list: Conversation[]): Conversation[] {
  return [...list].sort((a, b) =>
    (b.lastMessageAt || "").localeCompare(a.lastMessageAt || "")
  );
}

interface RawConversationRow {
  id: unknown;
  customer_id?: unknown;
  mode?: unknown;
  status?: unknown;
  last_message_at?: unknown;
  created_at?: unknown;
  customers?:
    | {
        id?: string | null;
        name?: string | null;
        external_id?: string | null;
        phone?: string | null;
        address?: string | null;
      }
    | Array<{
        id?: string | null;
        name?: string | null;
        external_id?: string | null;
        phone?: string | null;
        address?: string | null;
      }>
    | null;
  messages?: Array<{
    id?: unknown;
    sender?: unknown;
    body?: unknown;
    created_at?: unknown;
  }> | null;
}

function mapConversationRow(
  row: RawConversationRow,
  idx: number
): Conversation {
  const customer = Array.isArray(row.customers)
    ? row.customers[0]
    : row.customers;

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
  const customerName = customer?.name ? String(customer.name) : "عميل إنستغرام";
  const address = customer?.address ? String(customer.address) : "";
  const recipientIgsid = customer?.external_id
    ? String(customer.external_id).trim()
    : "";
  const lastMessageAt = String(
    row.last_message_at ??
      sortedMsgs[sortedMsgs.length - 1]?.created_at ??
      row.created_at ??
      ""
  );

  return {
    id: String(row.id),
    customerId: String(row.customer_id ?? customer?.id ?? ""),
    customerName,
    recipientIgsid,
    instagramHandle: recipientIgsid ? `@${recipientIgsid}` : "@instagram",
    customerPhone: customer?.phone ? String(customer.phone) : "—",
    customerCity: extractCity(address),
    customerAddress: address || "—",
    avatarLetter: customerName.charAt(0) || "ع",
    avatarTone: AVATAR_TONES[idx % AVATAR_TONES.length],
    lastMessage: lastMsg?.body || "لا توجد رسائل بعد",
    lastTime: lastMessageAt ? formatArabicTime(lastMessageAt) : "—",
    lastMessageAt,
    mode: (row.mode as ConversationMode) === "human" ? "human" : "ai",
    unread: false,
    messages,
    extractedCart: [],
    deliveryFee: 0,
  };
}

function mapSendDmErrorToArabic(code?: string, metaMessage?: string): string {
  switch (code) {
    case "INSTAGRAM_TOKEN_REVOKED":
      return "انتهت صلاحية ربط حساب إنستغرام. يرجى إعادة الربط من الإعدادات.";
    case "STORE_TOKEN_NOT_FOUND":
      return "حساب إنستغرام غير مربوط بهذا المتجر حالياً.";
    case "RECIPIENT_NOT_FOUND_IN_STORE":
    case "CONVERSATION_NOT_FOUND_IN_STORE":
      return "تعذّر العثور على بيانات العميل أو المحادثة في المتجر.";
    case "UNAUTHORIZED":
    case "FORBIDDEN":
    case "FORBIDDEN_STORE_ACCESS":
      return "انتهت جلستك أو لا تملك صلاحية الإرسال. يرجى تسجيل الدخول مجدداً.";
    case "META_NETWORK_ERROR":
      return "تعذّر الاتصال بخوادم إنستغرام. يرجى المحاولة مرة أخرى.";
    case "INSTAGRAM_API_ERROR":
      return metaMessage
        ? `رفض إنستغرام إرسال الرسالة: ${metaMessage}`
        : "تعذّر إرسال الرسالة عبر إنستغرام (قد تكون نافذة الـ 24 ساعة منتهية).";
    default:
      return "تعذّر إرسال الرد عبر إنستغرام. حاول مرة أخرى.";
  }
}

export function StoreDataProvider({ children }: { children: ReactNode }) {
  const { session, user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  const isAuthenticated = Boolean(session && userId);

  const [storeId, setStoreId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState<string>("دكان AI");
  const [notificationEmail, setNotificationEmail] = useState<string>("");
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] =
    useState<boolean>(true);
  const [customCategories, setCustomCategories] = useState<string[]>([]);
  const [lowStockThreshold, setLowStockThreshold] = useState<number>(5);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const resetStoreState = useCallback(() => {
    setStoreId(null);
    setStoreName("دكان AI");
    setNotificationEmail("");
    setEmailNotificationsEnabled(true);
    setCustomCategories([]);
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
          .select(
            "id, name, low_stock_threshold, notification_email, email_notifications_enabled, custom_categories"
          )
          .limit(1)
          .maybeSingle(),
        supabase
          .from("products")
          .select(
            "id, name, description, category, price, cost_price, competitor_price, competitor_name, stock_quantity, is_active, image_url, created_at, product_images ( image_path, is_primary )"
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("orders")
          .select(
            `
            id,
            customer_id,
            conversation_id,
            order_number,
            status,
            payment_method,
            total,
            created_at,
            customers ( name, phone, address ),
            order_items (
              id,
              product_id,
              quantity,
              unit_price,
              unit_cost,
              products ( name, cost_price, image_url )
            )
          `
          )
          .order("created_at", { ascending: false }),
        supabase
          .from("conversations")
          .select(
            `
            id,
            customer_id,
            mode,
            status,
            last_message_at,
            created_at,
            customers ( id, name, external_id, phone, address ),
            messages ( id, sender, body, created_at )
          `
          )
          .order("last_message_at", { ascending: false }),
      ]);

      if (storeRes.data) {
        setStoreId(String(storeRes.data.id));
        setStoreName(storeRes.data.name ? String(storeRes.data.name) : "دكان AI");
        setNotificationEmail(
          storeRes.data.notification_email
            ? String(storeRes.data.notification_email)
            : ""
        );
        setEmailNotificationsEnabled(
          storeRes.data.email_notifications_enabled !== false
        );
        const rawCats = Array.isArray(storeRes.data.custom_categories)
          ? (storeRes.data.custom_categories as unknown[])
              .map((c) => String(c ?? "").trim())
              .filter(Boolean)
          : [];
        setCustomCategories(Array.from(new Set(rawCats)));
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
        const directImageUrl = sanitizeImageUrl(
          typeof row.image_url === "string" ? row.image_url : null
        );
        const rawImgs = Array.isArray(row.product_images)
          ? (row.product_images as Array<{
              image_path?: string | null;
              is_primary?: boolean | null;
            }>)
          : [];
        const primaryImg =
          rawImgs.find((img) => img.is_primary && img.image_path) ??
          rawImgs.find((img) => img.image_path);
        const fallbackImageUrl = sanitizeImageUrl(
          primaryImg?.image_path ? String(primaryImg.image_path) : null
        );
        const resolvedImageUrl = directImageUrl ?? fallbackImageUrl ?? "";

        return {
          id: String(row.id),
          name: String(row.name ?? ""),
          subtitle: row.description ? String(row.description) : "",
          category: row.category ? String(row.category).trim() : "",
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
                image_url?: string | null;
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
            imageUrl: sanitizeImageUrl(prod?.image_url) ?? "",
          };
        });

        const createdAt = String(row.created_at ?? new Date().toISOString());
        const address = customer?.address ? String(customer.address) : "";

        return {
          id: String(row.id),
          orderNumber: `ORD-${row.order_number ?? "0"}`,
          customerId: row.customer_id ? String(row.customer_id) : undefined,
          conversationId: row.conversation_id
            ? String(row.conversation_id)
            : null,
          customerName: customer?.name ? String(customer.name) : "عميل إنستغرام",
          customerPhone: customer?.phone ? String(customer.phone) : "—",
          customerCity: extractCity(address),
          customerAddress: address || "—",
          status: (row.status as OrderStatus) ?? "pending",
          paymentMethod:
            row.payment_method === "cliq"
              ? ("cliq" as PaymentMethod)
              : ("cod" as PaymentMethod),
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
      const mappedConversations: Conversation[] = sortConversationsByRecent(
        (convsRes.data ?? []).map((row, idx) =>
          mapConversationRow(row as RawConversationRow, idx)
        )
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

  // Helper to fetch a single conversation (with customer + messages) when a new one arrives via Realtime
  const fetchAndMergeConversation = useCallback(async (conversationId: string) => {
    const { data, error: fetchErr } = await supabase
      .from("conversations")
      .select(
        `
        id,
        customer_id,
        mode,
        status,
        last_message_at,
        created_at,
        customers ( id, name, external_id, phone, address ),
        messages ( id, sender, body, created_at )
      `
      )
      .eq("id", conversationId)
      .maybeSingle();

    if (fetchErr || !data) return;

    setConversations((prev) => {
      const existingIdx = prev.findIndex((c) => c.id === conversationId);
      const mapped = mapConversationRow(
        data as RawConversationRow,
        existingIdx >= 0 ? existingIdx : prev.length
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = mapped;
        return sortConversationsByRecent(next);
      }
      return sortConversationsByRecent([mapped, ...prev]);
    });
  }, []);

  // Live Supabase Realtime listener (strictly gated on active authenticated session + storeId)
  useEffect(() => {
    if (!isAuthenticated || !storeId) return;

    const channel = supabase
      .channel(`matjari-inbox-realtime-${storeId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `store_id=eq.${storeId}`,
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            conversation_id?: string;
            sender?: "customer" | "ai" | "human";
            body?: string | null;
            created_at?: string;
          };
          const msgId = row.id ? String(row.id) : "";
          const convId = row.conversation_id ? String(row.conversation_id) : "";
          if (!msgId || !convId) return;

          const createdAt = row.created_at ?? new Date().toISOString();
          const bodyText = row.body ? String(row.body) : "";
          const sender: "customer" | "ai" | "human" =
            row.sender === "ai" || row.sender === "human"
              ? row.sender
              : "customer";

          let foundConversation = false;
          let matchedCustomerName = "عميل إنستغرام";
          setConversations((prev) => {
            const existingConv = prev.find((c) => c.id === convId);
            if (!existingConv) {
              return prev;
            }
            foundConversation = true;
            matchedCustomerName = existingConv.customerName || "عميل إنستغرام";
            const updated = prev.map((c) => {
              if (c.id !== convId) return c;
              // Deduplicate by message ID so optimistic/saved replies never render twice
              if (c.messages.some((m) => m.id === msgId)) {
                return c;
              }
              return {
                ...c,
                lastMessage: bodyText || c.lastMessage,
                lastTime: formatArabicTime(createdAt),
                lastMessageAt: createdAt,
                unread: sender === "customer" ? true : c.unread,
                messages: [
                  ...c.messages,
                  {
                    id: msgId,
                    sender,
                    body: bodyText,
                    timestamp: formatArabicTime(createdAt),
                  },
                ],
              };
            });
            return sortConversationsByRecent(updated);
          });

          if (sender === "customer") {
            void showForegroundNotificationIfNoWebPush({
              title: `رسالة جديدة من ${matchedCustomerName} — دكان AI`,
              body: bodyText || "وصلت رسالة جديدة عبر إنستغرام",
              route: "/inbox",
              tag: `dokkan-msg-${msgId}`,
            });
          }

          if (!foundConversation) {
            void fetchAndMergeConversation(convId);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "orders",
          filter: `store_id=eq.${storeId}`,
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            order_number?: number;
            total?: number;
          };
          const orderNum = row.order_number ? `#ORD-${row.order_number}` : "جديد";
          const totalFormatted = Number(row.total ?? 0).toFixed(2);
          void showForegroundNotificationIfNoWebPush({
            title: `طلب جديد ${orderNum} — دكان AI`,
            body: `قيمة الطلب: ${totalFormatted} د.أ — اضغط لفتح صفحة الطلبات`,
            route: "/orders",
            tag: `dokkan-order-${row.id ?? orderNum}`,
          });
          void loadAllFromSupabase();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "conversations",
          filter: `store_id=eq.${storeId}`,
        },
        (payload) => {
          const row = payload.new as { id?: string };
          if (row.id) {
            void fetchAndMergeConversation(String(row.id));
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "conversations",
          filter: `store_id=eq.${storeId}`,
        },
        (payload) => {
          const row = payload.new as {
            id?: string;
            mode?: string;
            last_message_at?: string | null;
          };
          const convId = row.id ? String(row.id) : "";
          if (!convId) return;

          setConversations((prev) => {
            if (!prev.some((c) => c.id === convId)) return prev;
            const updated = prev.map((c) => {
              if (c.id !== convId) return c;
              const nextMode: ConversationMode =
                row.mode === "human"
                  ? "human"
                  : row.mode === "ai"
                    ? "ai"
                    : c.mode;
              const nextLastAt = row.last_message_at
                ? String(row.last_message_at)
                : c.lastMessageAt;
              return {
                ...c,
                mode: nextMode,
                lastMessageAt: nextLastAt,
                lastTime: nextLastAt ? formatArabicTime(nextLastAt) : c.lastTime,
              };
            });
            return sortConversationsByRecent(updated);
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [isAuthenticated, storeId, fetchAndMergeConversation, loadAllFromSupabase]);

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

      const cleanImageUrl = sanitizeImageUrl(draft.imageUrl);
      const cleanCategory = draft.category.trim();

      const { data, error: insertErr } = await supabase
        .from("products")
        .insert({
          store_id: resolvedStoreId,
          name: draft.name.trim(),
          description: draft.subtitle.trim() || null,
          category: cleanCategory || null,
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
          image_url: cleanImageUrl,
        })
        .select(
          "id, name, description, category, price, cost_price, competitor_price, competitor_name, stock_quantity, is_active, image_url, created_at"
        )
        .single();

      if (insertErr) {
        setError(insertErr.message);
        return;
      }

      if (data) {
        const savedCategory = data.category ? String(data.category).trim() : "";
        if (savedCategory && !customCategories.includes(savedCategory)) {
          const nextCats = [...customCategories, savedCategory];
          setCustomCategories(nextCats);
          void supabase
            .from("stores")
            .update({ custom_categories: nextCats })
            .eq("id", resolvedStoreId);
        }

        const created: Product = {
          id: String(data.id),
          name: String(data.name),
          subtitle: data.description ? String(data.description) : "",
          category: savedCategory,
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
          imageUrl: sanitizeImageUrl(
            typeof data.image_url === "string" ? data.image_url : null
          ) ?? "",
          createdAt: String(data.created_at ?? new Date().toISOString()),
        };
        setProducts((prev) => [created, ...prev]);
      }
    },
    [customCategories, lowStockThreshold, storeId]
  );

  const updateProduct = useCallback(
    async (id: string, patch: Partial<Product>) => {
      const dbPatch: Record<string, unknown> = {};
      if (patch.name !== undefined) dbPatch.name = patch.name;
      if (patch.subtitle !== undefined) dbPatch.description = patch.subtitle;
      if (patch.category !== undefined) {
        dbPatch.category = patch.category.trim() || null;
      }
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
      if (patch.imageUrl !== undefined) {
        dbPatch.image_url = sanitizeImageUrl(patch.imageUrl);
      }

      const { error: updateErr } = await supabase
        .from("products")
        .update(dbPatch)
        .eq("id", id);

      if (updateErr) {
        setError(updateErr.message);
        return;
      }

      const cleanCat =
        patch.category !== undefined ? patch.category.trim() : undefined;
      if (cleanCat && !customCategories.includes(cleanCat) && storeId) {
        const nextCats = [...customCategories, cleanCat];
        setCustomCategories(nextCats);
        void supabase
          .from("stores")
          .update({ custom_categories: nextCats })
          .eq("id", storeId);
      }

      const normalizedPatch: Partial<Product> = {
        ...patch,
        ...(cleanCat !== undefined ? { category: cleanCat } : {}),
        ...(patch.imageUrl !== undefined
          ? { imageUrl: sanitizeImageUrl(patch.imageUrl) ?? "" }
          : {}),
      };

      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, ...normalizedPatch } : p))
      );
    },
    [customCategories, storeId]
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

  const confirmOrder = useCallback(async (orderId: string): Promise<ActionResult> => {
    const { error: rpcErr } = await supabase.rpc("approve_order", {
      p_order_id: orderId,
    });
    if (rpcErr) {
      setError(rpcErr.message);
      return { ok: false, error: rpcErr.message };
    }
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId ? { ...o, status: "confirmed" as OrderStatus } : o
      )
    );
    return { ok: true };
  }, []);

  const cancelOrder = useCallback(
    async (orderId: string): Promise<ActionResult> => {
      const targetOrder = orders.find((o) => o.id === orderId);
      if (targetOrder?.status === "cancelled") {
        return { ok: true };
      }

      const { data: rpcData, error: rpcErr } = await supabase.rpc(
        "cancel_order_and_restock",
        { p_order_id: orderId }
      );
      if (rpcErr) {
        setError(rpcErr.message);
        return { ok: false, error: rpcErr.message };
      }

      const resultObj =
        rpcData && typeof rpcData === "object"
          ? (rpcData as { already_cancelled?: boolean; restored?: boolean })
          : null;

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId ? { ...o, status: "cancelled" as OrderStatus } : o
        )
      );

      if (!resultObj?.already_cancelled && targetOrder && targetOrder.items.length > 0) {
        const qtyByProduct = new Map<string, number>();
        for (const item of targetOrder.items) {
          if (!item.productId || item.quantity <= 0) continue;
          qtyByProduct.set(
            item.productId,
            (qtyByProduct.get(item.productId) ?? 0) + item.quantity
          );
        }
        if (qtyByProduct.size > 0) {
          setProducts((prev) =>
            prev.map((p) => {
              const restoredQty = qtyByProduct.get(p.id);
              return restoredQty
                ? { ...p, stockQuantity: p.stockQuantity + restoredQty }
                : p;
            })
          );
        }
      }

      return { ok: true };
    },
    [orders]
  );

  const createManualOrder = useCallback(
    async (draft: ManualOrderDraft): Promise<ActionResult> => {
      const product = products.find((p) => p.id === draft.productId);
      if (!product) {
        return { ok: false, error: "يرجى اختيار منتج صالح أولاً." };
      }

      const qty = Math.max(1, Math.round(draft.quantity));
      if (!Number.isFinite(qty) || qty < 1) {
        return { ok: false, error: "الكمية يجب أن تكون 1 على الأقل." };
      }
      if (!product.botActive) {
        return { ok: false, error: "هذا المنتج غير مفعّل للطلب حالياً." };
      }
      if (product.stockQuantity < qty) {
        return {
          ok: false,
          error: `الكمية المتوفرة في المخزون (${product.stockQuantity}) غير كافية لهذا الطلب.`,
        };
      }

      let resolvedStoreId = storeId;
      if (!resolvedStoreId) {
        const { data: rpcStoreId } = await supabase.rpc("get_my_store_id");
        if (rpcStoreId) {
          resolvedStoreId = String(rpcStoreId);
          setStoreId(resolvedStoreId);
        }
      }
      if (!resolvedStoreId) {
        return { ok: false, error: "تعذّر تحديد معرف المتجر لإنشاء الطلب." };
      }

      const cleanName = draft.customerName.trim();
      const cleanPhone = draft.customerPhone.trim();
      const cleanCity = draft.customerCity.trim();
      const cleanStreet = draft.customerAddress.trim();
      const fullAddress =
        cleanStreet && cleanCity && !cleanStreet.startsWith(cleanCity)
          ? `${cleanCity} — ${cleanStreet}`
          : cleanStreet || cleanCity || "عمّان";

      let resolvedCustomerId = draft.customerId?.trim() || "";
      if (resolvedCustomerId) {
        await supabase
          .from("customers")
          .update({
            ...(cleanName ? { name: cleanName } : {}),
            ...(cleanPhone ? { phone: cleanPhone } : {}),
            ...(fullAddress ? { address: fullAddress } : {}),
          })
          .eq("id", resolvedCustomerId)
          .eq("store_id", resolvedStoreId);
      } else {
        const manualExtId = `manual-${
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        }`;
        const { data: insertedCustomer, error: custErr } = await supabase
          .from("customers")
          .insert({
            store_id: resolvedStoreId,
            channel: "instagram",
            external_id: manualExtId,
            name: cleanName || "عميل طلب يدوي",
            phone: cleanPhone || null,
            address: fullAddress,
            intent_status: "ready_to_buy",
          })
          .select("id")
          .single();

        if (custErr || !insertedCustomer?.id) {
          return {
            ok: false,
            error: "تعذّر حفظ بيانات العميل في قاعدة البيانات.",
          };
        }
        resolvedCustomerId = String(insertedCustomer.id);
      }

      const sourceMessageId = `manual:${resolvedStoreId}:${
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      }`;

      const { error: rpcErr } = await supabase.rpc("place_order_atomic", {
        p_store_id: resolvedStoreId,
        p_customer_id: resolvedCustomerId,
        p_source_message_id: sourceMessageId,
        p_items: [{ product_id: product.id, quantity: qty }],
        p_conversation_id: draft.conversationId ?? null,
        p_payment_method: draft.paymentMethod,
      });

      if (rpcErr) {
        const msg = rpcErr.message || "";
        if (msg.includes("INSUFFICIENT_STOCK")) {
          return {
            ok: false,
            error: "الكمية المطلوبة غير متوفرة في المخزون حالياً.",
          };
        }
        if (msg.includes("PRODUCT_INACTIVE")) {
          return { ok: false, error: "هذا المنتج غير مفعّل للطلب حالياً." };
        }
        return {
          ok: false,
          error: "تعذّر حفظ الطلب في قاعدة البيانات. حاول مرة أخرى.",
        };
      }

      await loadAllFromSupabase();
      return { ok: true };
    },
    [loadAllFromSupabase, products, storeId]
  );

  const createOrderFromConversation = useCallback(
    (_conversationId: string): Order | null => {
      return null;
    },
    []
  );

  const toggleConversationMode = useCallback(
    async (
      conversationId: string,
      mode: ConversationMode
    ): Promise<ActionResult> => {
      const previousMode =
        conversations.find((c) => c.id === conversationId)?.mode ?? "ai";

      // Optimistic UI update
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, mode } : c))
      );

      const { error: updateErr } = await supabase
        .from("conversations")
        .update({ mode })
        .eq("id", conversationId);

      if (updateErr) {
        // Rollback on failure
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId ? { ...c, mode: previousMode } : c
          )
        );
        return {
          ok: false,
          error: "تعذّر تحديث حالة البوت. يرجى المحاولة مرة أخرى.",
        };
      }

      return { ok: true };
    },
    [conversations]
  );

  const sendManualMessage = useCallback(
    async (conversationId: string, body: string): Promise<ActionResult> => {
      const trimmed = body.trim();
      if (!trimmed) {
        return { ok: false, error: "الرجاء كتابة رسالة قبل الإرسال." };
      }

      const targetConv = conversations.find((c) => c.id === conversationId);
      if (!targetConv) {
        return { ok: false, error: "تعذّر العثور على المحادثة المحددة." };
      }

      if (!targetConv.recipientIgsid) {
        return {
          ok: false,
          error: "معرف حساب العميل على إنستغرام غير متوفر لهذه المحادثة.",
        };
      }

      let resolvedStoreId = storeId;
      if (!resolvedStoreId) {
        const { data: rpcStoreId } = await supabase.rpc("get_my_store_id");
        if (rpcStoreId) {
          resolvedStoreId = String(rpcStoreId);
          setStoreId(resolvedStoreId);
        }
      }

      if (!resolvedStoreId) {
        return { ok: false, error: "تعذّر تحديد معرف المتجر لإرسال الرسالة." };
      }

      const { data, error: invokeErr } = await supabase.functions.invoke<{
        ok?: boolean;
        error?: string;
        meta_message?: string;
        message_id?: string | null;
        saved_message_id?: string | null;
        db_saved?: boolean;
      }>("instagram-send-dm", {
        body: {
          store_id: resolvedStoreId,
          recipient_igsid: targetConv.recipientIgsid,
          conversation_id: conversationId,
          message: trimmed,
          save_message: true,
        },
      });

      if (invokeErr || !data?.ok) {
        let errCode = data?.error;
        let metaMessage = data?.meta_message;
        if (!errCode && invokeErr) {
          try {
            const ctx = (invokeErr as { context?: Response }).context;
            if (ctx && typeof ctx.json === "function") {
              const parsed = (await ctx.json()) as {
                error?: string;
                meta_message?: string;
              };
              errCode = parsed?.error;
              metaMessage = parsed?.meta_message;
            }
          } catch {
            // fallback to generic Arabic message
          }
        }
        return {
          ok: false,
          error: mapSendDmErrorToArabic(errCode, metaMessage),
        };
      }

      // instagram-send-dm v11 already persists the message into public.messages & updates last_message_at.
      // Append locally using saved_message_id only if Realtime has not delivered it yet (zero duplicate bubbles).
      const savedId = data.saved_message_id ?? data.message_id ?? null;
      if (savedId) {
        const nowIso = new Date().toISOString();
        setConversations((prev) =>
          sortConversationsByRecent(
            prev.map((c) => {
              if (c.id !== conversationId) return c;
              if (c.messages.some((m) => m.id === savedId)) return c;
              return {
                ...c,
                lastMessage: trimmed,
                lastTime: formatArabicTime(nowIso),
                lastMessageAt: nowIso,
                messages: [
                  ...c.messages,
                  {
                    id: savedId,
                    sender: "human",
                    body: trimmed,
                    timestamp: formatArabicTime(nowIso),
                  },
                ],
              };
            })
          )
        );
      }

      return { ok: true };
    },
    [conversations, storeId]
  );

  const categories = useMemo(() => {
    const merged = new Set<string>(customCategories);
    for (const p of products) {
      const c = p.category.trim();
      if (c) merged.add(c);
    }
    return Array.from(merged);
  }, [customCategories, products]);

  const addCategory = useCallback(
    async (category: string): Promise<ActionResult> => {
      const trimmed = category.trim();
      if (!trimmed) {
        return { ok: false, error: "يرجى كتابة اسم التصنيف." };
      }
      if (categories.includes(trimmed)) {
        return { ok: false, error: "هذا التصنيف موجود بالفعل." };
      }

      let resolvedStoreId = storeId;
      if (!resolvedStoreId) {
        const { data: rpcStoreId } = await supabase.rpc("get_my_store_id");
        if (rpcStoreId) {
          resolvedStoreId = String(rpcStoreId);
          setStoreId(resolvedStoreId);
        }
      }
      if (!resolvedStoreId) {
        return { ok: false, error: "تعذّر تحديد معرف المتجر." };
      }

      const nextCats = [...customCategories, trimmed];
      setCustomCategories(nextCats);

      const { error: updateErr } = await supabase
        .from("stores")
        .update({ custom_categories: nextCats })
        .eq("id", resolvedStoreId);

      if (updateErr) {
        setCustomCategories(customCategories);
        return { ok: false, error: "تعذّر حفظ التصنيف الجديد." };
      }

      return { ok: true };
    },
    [categories, customCategories, storeId]
  );

  const deleteCategory = useCallback(
    async (category: string): Promise<ActionResult> => {
      const trimmed = category.trim();
      if (!trimmed || !storeId) {
        return { ok: false, error: "تعذّر حذف التصنيف." };
      }

      const prevCats = customCategories;
      const nextCats = customCategories.filter((c) => c !== trimmed);
      setCustomCategories(nextCats);

      const { error: storeErr } = await supabase
        .from("stores")
        .update({ custom_categories: nextCats })
        .eq("id", storeId);

      if (storeErr) {
        setCustomCategories(prevCats);
        return { ok: false, error: "تعذّر حذف التصنيف من المتجر." };
      }

      // Clear category on products that referenced this deleted category
      const affectedIds = products
        .filter((p) => p.category.trim() === trimmed)
        .map((p) => p.id);
      if (affectedIds.length > 0) {
        await supabase
          .from("products")
          .update({ category: null })
          .in("id", affectedIds);
        setProducts((prev) =>
          prev.map((p) =>
            p.category.trim() === trimmed ? { ...p, category: "" } : p
          )
        );
      }

      return { ok: true };
    },
    [customCategories, products, storeId]
  );

  const updateEmailSettings = useCallback(
    async (email: string, enabled: boolean): Promise<ActionResult> => {
      const trimmed = email.trim();
      if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        return {
          ok: false,
          error: "يرجى إدخال عنوان بريد إلكتروني صحيح.",
        };
      }

      let resolvedStoreId = storeId;
      if (!resolvedStoreId) {
        const { data: rpcStoreId } = await supabase.rpc("get_my_store_id");
        if (rpcStoreId) {
          resolvedStoreId = String(rpcStoreId);
          setStoreId(resolvedStoreId);
        }
      }
      if (!resolvedStoreId) {
        return { ok: false, error: "تعذّر تحديد معرف المتجر." };
      }

      const { error: updateErr } = await supabase
        .from("stores")
        .update({
          notification_email: trimmed || null,
          email_notifications_enabled: enabled,
        })
        .eq("id", resolvedStoreId);

      if (updateErr) {
        return {
          ok: false,
          error: "تعذّر حفظ إعدادات البريد الإلكتروني.",
        };
      }

      setNotificationEmail(trimmed);
      setEmailNotificationsEnabled(enabled);
      return { ok: true };
    },
    [storeId]
  );

  const sendTestOrderEmail = useCallback(
    async (overrideEmail?: string): Promise<ActionResult> => {
      const target = (overrideEmail ?? notificationEmail).trim();
      if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
        return {
          ok: false,
          error: "يرجى إدخال بريد إلكتروني صحيح أولاً.",
        };
      }

      const ordersUrl = `${window.location.origin}/orders`;
      const { data, error: invokeErr } = await supabase.functions.invoke<{
        ok?: boolean;
        message?: string;
        error?: string;
      }>("send-order-email", {
        body: {
          mode: "test",
          override_email: target,
          orders_url: ordersUrl,
        },
      });

      if (invokeErr || !data?.ok) {
        let msg = data?.message;
        if (!msg && invokeErr) {
          try {
            const ctx = (invokeErr as { context?: Response }).context;
            if (ctx && typeof ctx.json === "function") {
              const parsed = (await ctx.json()) as { message?: string };
              msg = parsed?.message;
            }
          } catch {
            // fallback below
          }
        }
        return {
          ok: false,
          error:
            msg ||
            "تعذّر إرسال الإيميل التجريبي. تأكد من ربط حساب Gmail في n8n وتفعيل الإعداد.",
        };
      }

      return { ok: true };
    },
    [notificationEmail]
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
      storeName,
      notificationEmail,
      emailNotificationsEnabled,
      categories,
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
      addCategory,
      deleteCategory,
      updateEmailSettings,
      sendTestOrderEmail,
      confirmOrder,
      cancelOrder,
      createManualOrder,
      createOrderFromConversation,
      toggleConversationMode,
      sendManualMessage,
    }),
    [
      storeId,
      storeName,
      notificationEmail,
      emailNotificationsEnabled,
      categories,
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
      addCategory,
      deleteCategory,
      updateEmailSettings,
      sendTestOrderEmail,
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
