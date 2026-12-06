export type ProductCategory = "عطور" | "أزياء" | "هدايا المنزل" | "إكسسوارات";

export interface Product {
  id: string;
  name: string;
  subtitle: string;
  category: ProductCategory;
  price: number;
  costPrice: number;
  competitorPrice?: number | null;
  competitorName?: string | null;
  stockQuantity: number;
  lowStockThreshold: number;
  botActive: boolean;
  imageUrl: string;
  createdAt: string;
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "shipped"
  | "delivered"
  | "cancelled";

export type PaymentMethod = "cod" | "cliq";

export interface OrderItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  imageUrl: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  customerId?: string;
  conversationId?: string | null;
  customerName: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  deliveryFee: number;
  source: "instagram_dm" | "manual";
  createdAt: string;
  displayDate: string;
  displayTime: string;
  dayOfWeek: "سبت" | "أحد" | "إثنين" | "ثلاثاء" | "أربعاء" | "خميس" | "جمعة";
  items: OrderItem[];
}

export type ConversationMode = "ai" | "human";

export interface ChatMessage {
  id: string;
  sender: "customer" | "ai" | "human";
  body: string;
  timestamp: string;
}

export interface ExtractedCartItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  imageUrl: string;
}

export interface Conversation {
  id: string;
  customerId: string;
  customerName: string;
  recipientIgsid: string;
  instagramHandle: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  avatarLetter: string;
  avatarTone: "emerald" | "sky" | "coral" | "amber";
  lastMessage: string;
  lastTime: string;
  lastMessageAt: string;
  mode: ConversationMode;
  unread: boolean;
  messages: ChatMessage[];
  extractedCart: ExtractedCartItem[];
  deliveryFee: number;
}

export interface OrderAlert {
  id: string;
  type: "new_order" | "low_stock" | "bot_summary" | "handoff";
  title: string;
  subtitle: string;
  unread: boolean;
  createdAt: string;
}

export type ReportTimeframe = "week" | "month" | "year";

export interface WeeklyBarPoint {
  day: string;
  revenue: number;
  profit: number;
  cogs: number;
  ordersCount: number;
}

export interface CityShare {
  city: string;
  revenue: number;
  percentage: number;
  color: string;
  barClass: string;
}

export interface FinancialMetrics {
  totalRevenue: number;
  totalCogs: number;
  netProfit: number;
  profitMarginPct: number;
  totalDeliveryCost: number;
  avgOrderValue: number;
  todaySales: number;
  todayProfit: number;
  todayOrdersCount: number;
  confirmedOrdersCount: number;
  pendingOrdersCount: number;
  pendingOrdersValue: number;
  cancelledOrdersCount: number;
  instagramRevenue: number;
  codSales: number;
  cliqSales: number;
  monthlyGoal: number;
  goalProgressPct: number;
  botRepliesToday: number;
  botOrdersToday: number;
  avgResponseSeconds: number;
  conversionRate: number;
}

export interface TopProfitableProduct {
  id: string;
  name: string;
  selling_price: number;
  cost_price: number;
  unit_profit: number;
  units_sold: number;
  total_profit: number;
}

export interface LowStockProductSnapshot {
  id: string;
  name: string;
  stock_quantity: number;
  price: number;
  cost_price: number;
}

export interface CitySalesSnapshot {
  city: string;
  orders_count: number;
  revenue: number;
}

export interface FinancialSnapshot {
  store_id: string;
  generated_at: string;
  total_revenue: number;
  total_cogs: number;
  net_profit: number;
  profit_margin_pct: number;
  orders_count: number;
  confirmed_orders_count: number;
  cancelled_orders_count: number;
  avg_order_value: number;
  today_revenue: number;
  today_profit: number;
  today_orders_count: number;
  top_profitable_products: TopProfitableProduct[];
  low_stock_products: LowStockProductSnapshot[];
  sales_by_city: CitySalesSnapshot[];
}

export type DailyActionCardType =
  | "بضاعة راكدة"
  | "طلبات ملغاة"
  | "مخزون حرج"
  | "تسعير ناقص";
export type DailyActionCardTone = "rose" | "amber" | "emerald";
export type DailyActionCardStatus = "pending" | "accepted" | "dismissed";

export interface DailyActionCard {
  id: string;
  type: DailyActionCardType;
  tone: DailyActionCardTone;
  hero_metric: string;
  hero_label: string;
  title: string;
  problem: string;
  action: string;
  cta_script?: string;
  status: DailyActionCardStatus;
  /** Optional backward-compatible summary line used by read-only sidebar views */
  bar_label?: string;
  evidence?: string;
  reason?: string;
}

export interface DailyInsight {
  id?: string;
  store_id: string;
  insight_date: string;
  financial_tip: string;
  marketing_tip: string;
  alert_tip?: string | null;
  cards?: DailyActionCard[];
  snapshot?: FinancialSnapshot | null;
  created_at?: string;
}

export interface AdvisorKpiItem {
  label: string;
  value: string;
  tone?: "emerald" | "amber" | "rose" | "neutral";
}

export interface AdvisorCompetitorItem {
  name: string;
  product?: string;
  price: string;
  diff?: string;
  url?: string;
}

export interface AdvisorTrendItem {
  topic: string;
  relevance: string;
  traffic?: string;
  why_trending?: string;
  source_name?: string;
  source_url?: string;
}

export interface AdvisorSourceItem {
  title: string;
  url?: string;
  type: "web" | "trends" | "internal";
}

export interface AdvisorStructuredReply {
  headline?: string;
  diagnosis?: string;
  kpis?: AdvisorKpiItem[];
  plan_steps?: string[];
  cta_script?: {
    title: string;
    body: string;
  } | null;
  competitors?: AdvisorCompetitorItem[];
  trends?: AdvisorTrendItem[];
  sources?: AdvisorSourceItem[];
}

export interface AdvisorChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  structured?: AdvisorStructuredReply | null;
  timestamp: string;
  isConfigNotice?: boolean;
}
