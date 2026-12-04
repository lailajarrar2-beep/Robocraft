export type ProductCategory = "عطور" | "أزياء" | "هدايا المنزل" | "إكسسوارات";

export interface Product {
  id: string;
  name: string;
  subtitle: string;
  category: ProductCategory;
  price: number;
  costPrice: number;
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
  customerName: string;
  instagramHandle: string;
  customerPhone: string;
  customerCity: string;
  customerAddress: string;
  avatarLetter: string;
  avatarTone: "emerald" | "sky" | "coral" | "amber";
  lastMessage: string;
  lastTime: string;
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
