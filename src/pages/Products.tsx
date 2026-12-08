import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useStoreData } from "../context/StoreDataContext";
import { supabase } from "../lib/supabase";
import { uploadCompressedProductImage } from "../utils/imageUpload";
import type { Product, ProductCategory } from "../types";
import { AnimatedNumber } from "../components/motion/AnimatedNumber";
import {
  SPRING_PILL,
  SPRING_POPOVER,
  StaggerCard,
  StaggerSection,
} from "../components/motion/SpatialMotion";

export function Products() {
  const {
    storeId,
    categories,
    products,
    error,
    addProduct,
    updateProduct,
    adjustStock,
    toggleProductBot,
    addCategory,
    deleteCategory,
  } = useStoreData();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const reduced = useReducedMotion();

  const [selectedCategory, setSelectedCategory] = useState<string>("الكل");
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryFeedback, setCategoryFeedback] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [editingCostId, setEditingCostId] = useState<string | null>(null);
  const [inlineCostVal, setInlineCostVal] = useState("");
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>(
    {}
  );

  // Inline competitor price edit
  const [editingCompId, setEditingCompId] = useState<string | null>(null);
  const [inlineCompPriceVal, setInlineCompPriceVal] = useState("");
  const [inlineCompNameVal, setInlineCompNameVal] = useState("");

  // Modal state (Add or Edit)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [name, setName] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [category, setCategory] = useState<ProductCategory>("");
  const [priceStr, setPriceStr] = useState("10.00");
  const [costPriceStr, setCostPriceStr] = useState("4.00");
  const [competitorPriceStr, setCompetitorPriceStr] = useState("");
  const [competitorName, setCompetitorName] = useState("");
  const [stockStr, setStockStr] = useState("10");
  const [botActive, setBotActive] = useState(true);
  const [imageMode, setImageMode] = useState<"upload" | "url">("upload");
  const [imageUrl, setImageUrl] = useState("");
  const [previewBroken, setPreviewBroken] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchParams.get("add") === "1") {
      openAddModal();
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  function openAddModal() {
    setEditingProduct(null);
    setName("");
    setSubtitle("");
    setCategory(categories[0] ?? "");
    setPriceStr("10.00");
    setCostPriceStr("4.00");
    setCompetitorPriceStr("");
    setCompetitorName("");
    setStockStr("10");
    setBotActive(true);
    setImageMode("upload");
    setImageUrl("");
    setPreviewBroken(false);
    setUploadStatus(null);
    setImageError(null);
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditingProduct(product);
    setName(product.name);
    setSubtitle(product.subtitle);
    setCategory(product.category);
    setPriceStr(product.price.toFixed(2));
    setCostPriceStr(product.costPrice.toFixed(2));
    setCompetitorPriceStr(
      product.competitorPrice !== null && product.competitorPrice !== undefined
        ? product.competitorPrice.toFixed(2)
        : ""
    );
    setCompetitorName(product.competitorName ?? "");
    setStockStr(String(product.stockQuantity));
    setBotActive(product.botActive);
    setImageMode(product.imageUrl ? "url" : "upload");
    setImageUrl(product.imageUrl ?? "");
    setPreviewBroken(false);
    setUploadStatus(null);
    setImageError(null);
    setModalOpen(true);
  }

  async function handleImageFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setImageError(null);
    setUploadStatus(null);
    setUploadingImage(true);

    try {
      let resolvedStoreId = storeId;
      if (!resolvedStoreId) {
        const { data: rpcStoreId } = await supabase.rpc("get_my_store_id");
        if (rpcStoreId) resolvedStoreId = String(rpcStoreId);
      }
      if (!resolvedStoreId) {
        throw new Error("تعذّر تحديد معرف المتجر لرفع الصورة.");
      }

      const { publicUrl, sizeKb } = await uploadCompressedProductImage(
        file,
        resolvedStoreId
      );
      setImageUrl(publicUrl);
      setPreviewBroken(false);
      setUploadStatus(`تم ضغط الصورة ورفعها بنجاح (${sizeKb} KB)`);
    } catch (err) {
      setImageError(
        err instanceof Error ? err.message : "تعذّر رفع الصورة. حاول مرة أخرى."
      );
    } finally {
      setUploadingImage(false);
    }
  }

  function handleDirectImageUrlChange(nextVal: string) {
    setImageUrl(nextVal);
    setPreviewBroken(false);
    setUploadStatus(null);
    const trimmed = nextVal.trim();
    if (trimmed && /^data:/i.test(trimmed)) {
      setImageError("غير مسموح بروابط Base64 — استخدم رابط https:// أو ارفع الصورة.");
    } else if (trimmed && !/^https?:\/\//i.test(trimmed)) {
      setImageError("يرجى إدخال رابط صورة يبدأ بـ https://");
    } else {
      setImageError(null);
    }
  }

  async function handleModalSubmit(e: FormEvent) {
    e.preventDefault();
    if (uploadingImage) return;

    const trimmedImg = imageUrl.trim();
    if (trimmedImg && (/^data:/i.test(trimmedImg) || !/^(https?:\/\/|\/)/i.test(trimmedImg))) {
      setImageError("يرجى إدخال رابط صورة صالح يبدأ بـ https:// أو رفع صورة.");
      return;
    }

    const parsedPrice = Math.max(0, Number(priceStr) || 0);
    const parsedCost = Math.max(0, Number(costPriceStr) || 0);
    const parsedStock = Math.max(0, Math.round(Number(stockStr) || 0));
    const trimmedCompPrice = competitorPriceStr.trim();
    const parsedCompPrice =
      trimmedCompPrice.length > 0 && Number.isFinite(Number(trimmedCompPrice))
        ? Math.max(0, Number(Number(trimmedCompPrice).toFixed(2)))
        : null;
    const trimmedCompName = competitorName.trim() || null;

    if (!name.trim()) return;

    if (editingProduct) {
      await updateProduct(editingProduct.id, {
        name: name.trim(),
        subtitle: subtitle.trim() || "منتج متجر إنستغرام",
        category,
        price: parsedPrice,
        costPrice: parsedCost,
        competitorPrice: parsedCompPrice,
        competitorName: trimmedCompName,
        stockQuantity: parsedStock,
        botActive,
        imageUrl: trimmedImg,
      });
    } else {
      await addProduct({
        name: name.trim(),
        subtitle: subtitle.trim() || "منتج جديد",
        category,
        price: parsedPrice,
        costPrice: parsedCost,
        competitorPrice: parsedCompPrice,
        competitorName: trimmedCompName,
        stockQuantity: parsedStock,
        botActive,
        imageUrl: trimmedImg,
      });
    }

    setModalOpen(false);
  }

  function startInlineCostEdit(product: Product) {
    setEditingCostId(product.id);
    setInlineCostVal(product.costPrice.toFixed(2));
  }

  async function commitInlineCost(productId: string) {
    const val = Math.max(0, Number(inlineCostVal) || 0);
    await updateProduct(productId, { costPrice: Number(val.toFixed(2)) });
    setEditingCostId(null);
  }

  function startInlineCompEdit(product: Product) {
    setEditingCompId(product.id);
    setInlineCompPriceVal(
      product.competitorPrice !== null && product.competitorPrice !== undefined
        ? product.competitorPrice.toFixed(2)
        : ""
    );
    setInlineCompNameVal(product.competitorName ?? "");
  }

  async function commitInlineComp(productId: string) {
    const trimmed = inlineCompPriceVal.trim();
    const nextPrice =
      trimmed.length > 0 && Number.isFinite(Number(trimmed))
        ? Math.max(0, Number(Number(trimmed).toFixed(2)))
        : null;
    const nextName = inlineCompNameVal.trim() || null;
    await updateProduct(productId, {
      competitorPrice: nextPrice,
      competitorName: nextName,
    });
    setEditingCompId(null);
  }

  function handleLiveCompetitorLookup(product: Product) {
    const compHint =
      product.competitorPrice !== null && product.competitorPrice !== undefined
        ? ` (سعر المنافس المسجل عندي ${product.competitorPrice.toFixed(2)} د.أ${
            product.competitorName ? ` لدى ${product.competitorName}` : ""
          })`
        : "";
    const prompt = `ابحث على الإنترنت عن أسعار المنافسين في الأردن لمنتج "${product.name}" (سعر بيعي ${product.price.toFixed(2)} د.أ وتكلفتي ${product.costPrice.toFixed(2)} د.أ)${compHint}، وقارن موقعي السعري واقترح أفضل خطة تسعير أو عرض.`;
    navigate(`/advisor?q=${encodeURIComponent(prompt)}`);
  }

  async function handleQuickAddCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setAddingCategory(false);
      return;
    }
    const res = await addCategory(trimmed);
    if (res.ok) {
      setNewCategoryName("");
      setAddingCategory(false);
      setCategoryFeedback(null);
    } else if (res.error) {
      setCategoryFeedback(res.error);
    }
  }

  async function handleQuickDeleteCategory(cat: string) {
    const res = await deleteCategory(cat);
    if (res.ok && selectedCategory === cat) {
      setSelectedCategory("الكل");
    }
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== "الكل" && p.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.competitorName ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, selectedCategory, search]);

  const kpis = useMemo(() => {
    const total = products.length;
    const activeBot = products.filter((p) => p.botActive).length;
    const lowStock = products.filter(
      (p) => p.stockQuantity <= p.lowStockThreshold
    ).length;
    const avgMargin =
      total > 0
        ? products.reduce((acc, p) => {
            if (p.price <= 0) return acc;
            return acc + ((p.price - p.costPrice) / p.price) * 100;
          }, 0) / total
        : 0;
    return { total, activeBot, lowStock, avgMargin };
  }, [products]);

  // Live modal profit + competitor comparison calculation
  const liveModalPrice = Math.max(0, Number(priceStr) || 0);
  const liveModalCost = Math.max(0, Number(costPriceStr) || 0);
  const liveModalProfit = liveModalPrice - liveModalCost;
  const liveModalMargin =
    liveModalPrice > 0 ? (liveModalProfit / liveModalPrice) * 100 : 0;
  const liveModalCompPrice =
    competitorPriceStr.trim().length > 0 &&
    Number.isFinite(Number(competitorPriceStr))
      ? Math.max(0, Number(competitorPriceStr))
      : null;

  return (
    <div className="flex flex-col gap-5 flex-1">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div>
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-ink">
            المنتجات والمخزون
          </h1>
          <p className="font-body text-body-md text-ink/85 mt-1">
            أدر أسعار البيع والشراء، أسعار المنافسين، صافي الربح لكل قطعة،
            وتفعيل المنتجات في بوت إنستغرام
          </p>
        </div>

        <motion.button
          type="button"
          whileTap={reduced ? undefined : { scale: 0.97 }}
          onClick={openAddModal}
          className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-5 py-2.5 font-label text-label-md shadow-sm hover:bg-charcoal transition-colors"
        >
          <span
            className="material-symbols-outlined text-[18px]"
            aria-hidden="true"
          >
            add
          </span>
          <span>إضافة منتج</span>
        </motion.button>
      </div>

      {error && (
        <div className="rounded-lg bg-danger/10 border border-danger/25 px-4 py-3 text-body-sm text-danger-text">
          تعذّر تحميل المنتجات: {error}
        </div>
      )}

      {/* Top Row: 3 Compact KPI Summary Cards */}
      <StaggerSection className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
        <StaggerCard className="rounded-lg liquid-glass p-4 flex items-center justify-between gap-3">
          <div>
            <span className="font-label text-label-md text-ink-muted">
              إجمالي المنتجات
            </span>
            <p className="font-headline text-headline-md text-ink tabular-nums mt-0.5">
              <AnimatedNumber value={kpis.total} suffix=" منتج" />
            </p>
            <span className="font-body text-label-sm text-success-text tabular-nums">
              متوسط هامش الربح {kpis.avgMargin.toFixed(0)}%
            </span>
          </div>
          <span className="w-10 h-10 rounded-full bg-surface-container/80 text-ink flex items-center justify-center shrink-0">
            <span
              className="material-symbols-outlined text-[20px]"
              aria-hidden="true"
            >
              inventory_2
            </span>
          </span>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 flex items-center justify-between gap-3">
          <div>
            <span className="font-label text-label-md text-ink-muted">
              نشط ببوت إنستغرام
            </span>
            <p className="font-headline text-headline-md text-success-text tabular-nums mt-0.5">
              <AnimatedNumber value={kpis.activeBot} suffix=" منتج" />
            </p>
            <span className="font-body text-label-sm text-ink-muted">
              متاح للطلب التلقائي
            </span>
          </div>
          <span className="w-10 h-10 rounded-full bg-success/15 text-success-text flex items-center justify-center shrink-0">
            <span
              className="material-symbols-outlined text-[20px]"
              aria-hidden="true"
            >
              smart_toy
            </span>
          </span>
        </StaggerCard>

        <StaggerCard className="rounded-lg liquid-glass p-4 flex items-center justify-between gap-3">
          <div>
            <span className="font-label text-label-md text-ink-muted">
              مخزون منخفض
            </span>
            <p className="font-headline text-headline-md text-warning-text tabular-nums mt-0.5">
              <AnimatedNumber value={kpis.lowStock} suffix=" منتجات" />
            </p>
            <span className="font-body text-label-sm text-ink-muted">
              5 قطع أو أقل
            </span>
          </div>
          <span className="w-10 h-10 rounded-full bg-amber/15 text-warning-text flex items-center justify-center shrink-0">
            <span
              className="material-symbols-outlined text-[20px]"
              aria-hidden="true"
            >
              warning
            </span>
          </span>
        </StaggerCard>
      </StaggerSection>

      {/* Dynamic Merchant-Defined Category Pills & Quick Manager + Search */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl liquid-glass-pill p-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory("الكل")}
              className="relative rounded-full px-4 py-1.5 font-label text-label-md transition-colors"
            >
              {selectedCategory === "الكل" && (
                <motion.span
                  layoutId="productsCategoryPill"
                  transition={SPRING_PILL}
                  className="absolute inset-0 rounded-full bg-primary shadow-sm"
                />
              )}
              <span
                className={`relative z-10 ${
                  selectedCategory === "الكل"
                    ? "text-on-primary"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                الكل ({products.length})
              </span>
            </button>

            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <div
                  key={cat}
                  className="relative inline-flex items-center rounded-full"
                >
                  {active && (
                    <motion.span
                      layoutId="productsCategoryPill"
                      transition={SPRING_PILL}
                      className="absolute inset-0 rounded-full bg-primary shadow-sm"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`relative z-10 rounded-r-full pr-3.5 pl-1.5 py-1.5 font-label text-label-md transition-colors ${
                      active ? "text-on-primary" : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    {cat}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleQuickDeleteCategory(cat)}
                    aria-label={`حذف تصنيف ${cat}`}
                    title={`حذف تصنيف ${cat}`}
                    className={`relative z-10 rounded-l-full pl-2.5 pr-1 py-1.5 transition-colors ${
                      active
                        ? "text-on-primary/80 hover:text-on-primary"
                        : "text-ink-muted/70 hover:text-danger-text"
                    }`}
                  >
                    <span className="material-symbols-outlined text-[13px]">
                      close
                    </span>
                  </button>
                </div>
              );
            })}

            {addingCategory ? (
              <div className="inline-flex items-center gap-1 rounded-full bg-surface-container border border-primary/50 px-2.5 py-1">
                <input
                  type="text"
                  autoFocus
                  value={newCategoryName}
                  onChange={(e) => {
                    setNewCategoryName(e.target.value);
                    setCategoryFeedback(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleQuickAddCategory();
                    } else if (e.key === "Escape") {
                      setAddingCategory(false);
                      setNewCategoryName("");
                    }
                  }}
                  placeholder="اسم التصنيف..."
                  className="bg-transparent border-0 p-0 text-label-md text-ink placeholder:text-ink-muted focus:outline-none w-28"
                />
                <button
                  type="button"
                  onClick={() => void handleQuickAddCategory()}
                  aria-label="حفظ التصنيف"
                  className="w-6 h-6 rounded-full bg-primary text-on-primary flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[14px]">
                    check
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingCategory(false);
                    setNewCategoryName("");
                  }}
                  aria-label="إلغاء"
                  className="w-6 h-6 rounded-full hover:bg-surface-variant text-ink-muted flex items-center justify-center"
                >
                  <span className="material-symbols-outlined text-[14px]">
                    close
                  </span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAddingCategory(true)}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-outline/60 hover:border-primary px-3 py-1.5 font-label text-label-sm text-ink-muted hover:text-ink transition-colors"
              >
                <span className="material-symbols-outlined text-[14px]">
                  add
                </span>
                <span>تصنيف جديد</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-full liquid-glass-pill px-3.5 py-1.5">
            <span
              className="material-symbols-outlined text-[16px] text-ink-muted"
              aria-hidden="true"
            >
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم المنتج أو المنافس..."
              aria-label="بحث باسم المنتج"
              className="bg-transparent border-0 p-0 text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-0 w-48"
            />
          </div>
        </div>

        {categoryFeedback && (
          <p className="font-label text-label-sm text-danger-text px-2">
            {categoryFeedback}
          </p>
        )}
      </div>

      {/* Frosted Product Catalog Table with Cost Price, Competitor Price & Net Profit / Unit */}
      <section className="flex-1 rounded-lg liquid-glass p-5 overflow-x-auto">
        <table className="w-full text-right border-collapse min-w-[940px]">
          <thead>
            <tr className="border-b border-outline/40 text-ink-muted">
              <th className="pb-3 font-label text-label-md">المنتج</th>
              <th className="pb-3 font-label text-label-md">سعر الشراء</th>
              <th className="pb-3 font-label text-label-md">سعر البيع</th>
              <th className="pb-3 font-label text-label-md">سعر المنافس</th>
              <th className="pb-3 font-label text-label-md">
                صافي الربح / قطعة
              </th>
              <th className="pb-3 font-label text-label-md">المخزون</th>
              <th className="pb-3 font-label text-label-md">البوت</th>
              <th className="pb-3 font-label text-label-md text-left">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline/30">
            {filteredProducts.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="py-12 text-center font-body text-body-md text-ink-muted"
                >
                  لا توجد منتجات بعد — أضف أول منتج لبدء تتبع المخزون والأرباح
                </td>
              </tr>
            ) : (
              filteredProducts.map((product) => {
                const isLow =
                  product.stockQuantity <= product.lowStockThreshold;
                const unitProfit = product.price - product.costPrice;
                const marginPct =
                  product.price > 0
                    ? Math.round((unitProfit / product.price) * 100)
                    : 0;
                const isProfitPositive = unitProfit >= 0;

                const hasCompPrice =
                  product.competitorPrice !== null &&
                  product.competitorPrice !== undefined;
                const compDiff = hasCompPrice
                  ? product.price - (product.competitorPrice as number)
                  : 0;

                return (
                  <tr
                    key={product.id}
                    className="hover:bg-surface-container/40 transition-colors"
                  >
                    <td className="py-3.5">
                      <div className="flex items-center gap-3">
                        {product.imageUrl &&
                        !failedThumbIds[`${product.id}-${product.imageUrl}`] ? (
                          <img
                            src={product.imageUrl}
                            alt={product.name}
                            loading="lazy"
                            onError={() =>
                              setFailedThumbIds((prev) => ({
                                ...prev,
                                [`${product.id}-${product.imageUrl}`]: true,
                              }))
                            }
                            className="w-11 h-11 rounded-md object-cover shrink-0 border border-surface-container bg-surface-variant"
                          />
                        ) : (
                          <span className="w-11 h-11 rounded-md bg-surface-container/80 border border-surface-container text-ink-muted flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[20px]">
                              inventory_2
                            </span>
                          </span>
                        )}
                        <div>
                          <p className="font-title text-body-md text-ink">
                            {product.name}
                          </p>
                          {isLow ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber/15 text-warning-text px-2 py-0.5 font-label text-label-sm mt-0.5">
                              مخزون منخفض
                            </span>
                          ) : (
                            <span className="font-body text-label-sm text-ink-muted line-clamp-1 max-w-[210px]">
                              {product.subtitle || "—"}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Inline-editable Cost Price (سعر الشراء) */}
                    <td className="py-3.5">
                      {editingCostId === product.id ? (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            step="0.25"
                            min="0"
                            autoFocus
                            value={inlineCostVal}
                            onChange={(e) => setInlineCostVal(e.target.value)}
                            onBlur={() => void commitInlineCost(product.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void commitInlineCost(product.id);
                              } else if (e.key === "Escape") {
                                setEditingCostId(null);
                              }
                            }}
                            className="w-20 rounded-sm bg-surface-container border border-primary px-2 py-1 text-body-sm text-ink tabular-nums focus:outline-none"
                          />
                          <span className="text-label-sm text-ink-muted">
                            د.أ
                          </span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startInlineCostEdit(product)}
                          title="اضغط لتعديل سعر الشراء"
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-surface-container/75 font-body text-body-md text-ink-muted hover:text-ink tabular-nums transition-colors"
                        >
                          <span>{product.costPrice.toFixed(2)} د.أ</span>
                          <span
                            className="material-symbols-outlined text-[13px] opacity-60"
                            aria-hidden="true"
                          >
                            edit
                          </span>
                        </button>
                      )}
                    </td>

                    {/* Selling Price */}
                    <td className="py-3.5 font-title text-body-md text-ink tabular-nums">
                      {product.price.toFixed(2)} د.أ
                    </td>

                    {/* Manual Competitor Price (inline-editable) */}
                    <td className="py-3.5">
                      {editingCompId === product.id ? (
                        <div className="flex flex-col gap-1.5 max-w-[165px]">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="0.25"
                              min="0"
                              autoFocus
                              placeholder="السعر"
                              value={inlineCompPriceVal}
                              onChange={(e) =>
                                setInlineCompPriceVal(e.target.value)
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  void commitInlineComp(product.id);
                                } else if (e.key === "Escape") {
                                  setEditingCompId(null);
                                }
                              }}
                              className="w-20 rounded-sm bg-surface-container border border-primary px-2 py-1 text-body-sm text-ink tabular-nums focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void commitInlineComp(product.id)}
                              aria-label="حفظ سعر المنافس"
                              className="w-7 h-7 rounded-sm bg-primary text-on-primary flex items-center justify-center shrink-0"
                            >
                              <span className="material-symbols-outlined text-[15px]">
                                check
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCompId(null)}
                              aria-label="إلغاء"
                              className="w-7 h-7 rounded-sm bg-surface-variant text-ink flex items-center justify-center shrink-0"
                            >
                              <span className="material-symbols-outlined text-[15px]">
                                close
                              </span>
                            </button>
                          </div>
                          <input
                            type="text"
                            placeholder="اسم المنافس (اختياري)"
                            value={inlineCompNameVal}
                            onChange={(e) =>
                              setInlineCompNameVal(e.target.value)
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                void commitInlineComp(product.id);
                              } else if (e.key === "Escape") {
                                setEditingCompId(null);
                              }
                            }}
                            className="w-full rounded-sm bg-surface-container border border-outline/60 px-2 py-1 text-label-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                          />
                        </div>
                      ) : hasCompPrice ? (
                        <button
                          type="button"
                          onClick={() => startInlineCompEdit(product)}
                          title="اضغط لتعديل سعر المنافس"
                          className="text-right group rounded-md px-2 py-1 hover:bg-surface-container/75 transition-colors"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="font-title text-body-sm text-ink tabular-nums">
                              {(product.competitorPrice as number).toFixed(2)}{" "}
                              د.أ
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-label text-label-sm tabular-nums ${
                                compDiff > 0
                                  ? "bg-amber/15 text-warning-text"
                                  : compDiff < 0
                                    ? "bg-success/15 text-success-text"
                                    : "bg-surface-variant/80 text-ink-muted"
                              }`}
                            >
                              {compDiff > 0
                                ? `+${compDiff.toFixed(2)}`
                                : compDiff < 0
                                  ? `${compDiff.toFixed(2)}`
                                  : "مطابق"}
                            </span>
                          </div>
                          {product.competitorName && (
                            <span className="block font-body text-label-sm text-ink-muted truncate max-w-[140px]">
                              {product.competitorName}
                            </span>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startInlineCompEdit(product)}
                          className="inline-flex items-center gap-1 rounded-full bg-surface-container/65 hover:bg-surface-container border border-outline/35 px-2.5 py-1 font-label text-label-sm text-ink-muted hover:text-ink transition-colors"
                        >
                          <span
                            className="material-symbols-outlined text-[13px]"
                            aria-hidden="true"
                          >
                            add
                          </span>
                          <span>سعر منافس</span>
                        </button>
                      )}
                    </td>

                    {/* Auto-calculated Net Profit / Unit */}
                    <td className="py-3.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-title text-body-md tabular-nums ${
                            isProfitPositive
                              ? "text-success-text"
                              : "text-danger-text"
                          }`}
                        >
                          {isProfitPositive ? "+" : ""}
                          {unitProfit.toFixed(2)} د.أ
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-label text-label-sm tabular-nums ${
                            isProfitPositive
                              ? "bg-success/15 text-success-text"
                              : "bg-danger/15 text-danger-text"
                          }`}
                        >
                          {marginPct}%
                        </span>
                      </div>
                    </td>

                    {/* Stock Stepper */}
                    <td className="py-3.5">
                      <div className="inline-flex items-center gap-2 rounded-full bg-surface-container/80 border border-surface-container px-2 py-1">
                        <button
                          type="button"
                          onClick={() => void adjustStock(product.id, -1)}
                          aria-label="إنقاص الكمية"
                          className="w-6 h-6 rounded-full bg-surface-variant text-ink flex items-center justify-center hover:bg-primary hover:text-on-primary transition-colors"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-label text-label-md text-ink tabular-nums">
                          {product.stockQuantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => void adjustStock(product.id, 1)}
                          aria-label="زيادة الكمية"
                          className="w-6 h-6 rounded-full bg-surface-variant text-ink flex items-center justify-center hover:bg-primary hover:text-on-primary transition-colors"
                        >
                          +
                        </button>
                      </div>
                    </td>

                    {/* Bot Active Toggle */}
                    <td className="py-3.5">
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={product.botActive}
                          onChange={() => void toggleProductBot(product.id)}
                          className="sr-only peer"
                          aria-label="تفعيل في البوت"
                        />
                        <span className="w-9 h-5 rounded-full bg-outline peer-checked:bg-success relative transition-colors after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:w-4 after:h-4 after:rounded-full after:bg-surface-container after:transition-transform peer-checked:after:-translate-x-4" />
                      </label>
                    </td>

                    {/* Actions: Live AI Competitor Lookup + Edit Modal */}
                    <td className="py-3.5 text-left">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleLiveCompetitorLookup(product)}
                          title="بحث حي عن أسعار المنافسين في الأردن عبر المستشار الذكي"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-start/12 hover:bg-emerald-deep hover:text-on-primary border border-emerald-start/25 px-2.5 py-1 font-label text-label-sm text-emerald-deep transition-colors"
                        >
                          <span
                            className="material-symbols-outlined text-[14px]"
                            aria-hidden="true"
                          >
                            travel_explore
                          </span>
                          <span>قارن بالسوق</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(product)}
                          className="inline-flex items-center gap-1 rounded-full bg-surface-container/75 hover:bg-surface-container border border-surface-container px-2.5 py-1 font-label text-label-sm text-ink transition-colors"
                        >
                          <span
                            className="material-symbols-outlined text-[14px]"
                            aria-hidden="true"
                          >
                            tune
                          </span>
                          <span>تعديل</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>

      {/* Floating Glass Modal: Add / Edit Product with Cost Price, Competitor Pricing & Live Profit Preview */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setModalOpen(false)}
            className="fixed inset-0 z-50 bg-primary/30 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={
                reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }
              }
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={
                reduced ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={SPRING_POPOVER}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-xl liquid-glass-popover p-6 flex flex-col gap-4 max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-outline/30 pb-3">
                <div>
                  <h2 className="font-title text-title-lg text-ink">
                    {editingProduct ? "تعديل المنتج" : "إضافة منتج جديد"}
                  </h2>
                  <p className="font-body text-body-sm text-ink-muted">
                    أدخل سعر الشراء والبيع وسعر المنافس (اختياري) لتحليل الربحية
                    والتسعير
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-full hover:bg-surface-variant/70 flex items-center justify-center text-ink-muted"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    close
                  </span>
                </button>
              </div>

              <form onSubmit={handleModalSubmit} className="flex flex-col gap-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      اسم المنتج
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="مثال: شاحن سريع 65W GaN"
                      className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      التصنيف (اختر أو اكتب تصنيفاً جديداً)
                    </label>
                    <input
                      type="text"
                      list="merchant-product-categories"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="مثال: إلكترونيات، ملابس، هدايا..."
                      className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                    />
                    <datalist id="merchant-product-categories">
                      {categories.map((cat) => (
                        <option key={cat} value={cat} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block font-label text-label-md text-ink mb-1">
                    وصف مختصر للبوت
                  </label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder="مثال: مقاسات S / M / L • خامة فاخرة"
                    className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3.5 py-2.5 text-body-md text-ink focus:outline-none focus:border-primary"
                  />
                </div>

                {/* Lightweight Product Image: Auto-Compressed Upload OR Direct URL */}
                <div className="rounded-md bg-surface/75 border border-outline/35 p-3 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-label text-label-md text-ink inline-flex items-center gap-1.5">
                      <span
                        className="material-symbols-outlined text-[16px] text-ink-muted"
                        aria-hidden="true"
                      >
                        image
                      </span>
                      صورة المنتج (اختياري)
                    </span>
                    <div className="inline-flex items-center gap-1 rounded-full bg-surface-container/80 p-0.5 border border-outline/30">
                      <button
                        type="button"
                        onClick={() => {
                          setImageMode("upload");
                          setImageError(null);
                        }}
                        className={`rounded-full px-2.5 py-1 font-label text-label-sm transition-colors ${
                          imageMode === "upload"
                            ? "bg-primary text-on-primary shadow-sm"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        رفع صورة (مضغوطة)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImageMode("url");
                          setImageError(null);
                        }}
                        className={`rounded-full px-2.5 py-1 font-label text-label-sm transition-colors ${
                          imageMode === "url"
                            ? "bg-primary text-on-primary shadow-sm"
                            : "text-ink-muted hover:text-ink"
                        }`}
                      >
                        رابط مباشر
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {/* Live Preview with Clean Icon Fallback */}
                    <div className="relative w-16 h-16 rounded-md overflow-hidden border border-outline/40 bg-surface-container/90 flex items-center justify-center shrink-0">
                      {imageUrl.trim() &&
                      /^(https?:\/\/|\/)/i.test(imageUrl.trim()) &&
                      !previewBroken ? (
                        <img
                          src={imageUrl.trim()}
                          alt={name || "معاينة صورة المنتج"}
                          onError={() => setPreviewBroken(true)}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span
                          className="material-symbols-outlined text-[24px] text-ink-muted"
                          aria-hidden="true"
                        >
                          inventory_2
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                      {imageMode === "upload" ? (
                        <>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => void handleImageFileChange(e)}
                            className="hidden"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={uploadingImage}
                              onClick={() => fileInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 rounded-full bg-surface-container hover:bg-surface-variant border border-outline/50 px-3.5 py-1.5 font-label text-label-sm text-ink transition-colors disabled:opacity-60"
                            >
                              {uploadingImage ? (
                                <span
                                  className="w-3.5 h-3.5 rounded-full border-2 border-ink/30 border-t-ink animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <span
                                  className="material-symbols-outlined text-[15px]"
                                  aria-hidden="true"
                                >
                                  cloud_upload
                                </span>
                              )}
                              <span>
                                {uploadingImage
                                  ? "جاري الضغط والرفع..."
                                  : imageUrl
                                    ? "تغيير الصورة"
                                    : "اختر صورة للرفع"}
                              </span>
                            </button>
                            {imageUrl && !uploadingImage && (
                              <button
                                type="button"
                                onClick={() => {
                                  setImageUrl("");
                                  setPreviewBroken(false);
                                  setUploadStatus(null);
                                  setImageError(null);
                                }}
                                className="font-label text-label-sm text-danger-text hover:underline"
                              >
                                إزالة
                              </button>
                            )}
                          </div>
                          <span className="font-body text-label-sm text-ink-muted">
                            ضغط تلقائي (حد أقصى 800px وأقل من 150 KB)
                          </span>
                        </>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="url"
                            dir="ltr"
                            value={imageUrl}
                            onChange={(e) =>
                              handleDirectImageUrlChange(e.target.value)
                            }
                            placeholder="https://example.com/product.jpg"
                            className="flex-1 min-w-0 rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3 py-2 text-body-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary"
                          />
                          {imageUrl && (
                            <button
                              type="button"
                              onClick={() => {
                                setImageUrl("");
                                setPreviewBroken(false);
                                setImageError(null);
                              }}
                              aria-label="مسح الرابط"
                              className="w-8 h-8 rounded-full hover:bg-surface-variant/70 flex items-center justify-center text-ink-muted shrink-0"
                            >
                              <span className="material-symbols-outlined text-[16px]">
                                close
                              </span>
                            </button>
                          )}
                        </div>
                      )}

                      {uploadStatus && (
                        <span className="font-label text-label-sm text-success-text">
                          {uploadStatus}
                        </span>
                      )}
                      {imageError && (
                        <span className="font-label text-label-sm text-danger-text">
                          {imageError}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Cost Price + Selling Price + Stock */}
                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      سعر الشراء (د.أ)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      required
                      value={costPriceStr}
                      onChange={(e) => setCostPriceStr(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      سعر البيع (د.أ)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      required
                      value={priceStr}
                      onChange={(e) => setPriceStr(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block font-label text-label-md text-ink mb-1">
                      المخزون
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={stockStr}
                      onChange={(e) => setStockStr(e.target.value)}
                      className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3 py-2.5 text-body-md text-ink tabular-nums focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                {/* Optional Manual Competitor Pricing */}
                <div className="rounded-md bg-surface/75 border border-outline/35 p-3 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-md text-ink inline-flex items-center gap-1.5">
                      <span
                        className="material-symbols-outlined text-[16px] text-ink-muted"
                        aria-hidden="true"
                      >
                        compare_arrows
                      </span>
                      مقارنة المنافس (اختياري)
                    </span>
                    {liveModalCompPrice !== null && (
                      <span
                        className={`rounded-full px-2 py-0.5 font-label text-label-sm tabular-nums ${
                          liveModalPrice > liveModalCompPrice
                            ? "bg-amber/15 text-warning-text"
                            : "bg-success/15 text-success-text"
                        }`}
                      >
                        {liveModalPrice > liveModalCompPrice
                          ? `سعرك أعلى بـ ${(liveModalPrice - liveModalCompPrice).toFixed(2)} د.أ`
                          : liveModalPrice < liveModalCompPrice
                            ? `سعرك أرخص بـ ${(liveModalCompPrice - liveModalPrice).toFixed(2)} د.أ`
                            : "مطابق لسعر المنافس"}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-label text-label-sm text-ink-muted mb-1">
                        سعر المنافس (د.أ)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        value={competitorPriceStr}
                        onChange={(e) => setCompetitorPriceStr(e.target.value)}
                        placeholder="مثال: 22.00"
                        className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3 py-2 text-body-sm text-ink tabular-nums focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label className="block font-label text-label-sm text-ink-muted mb-1">
                        اسم المتجر المنافس
                      </label>
                      <input
                        type="text"
                        value={competitorName}
                        onChange={(e) => setCompetitorName(e.target.value)}
                        placeholder="مثال: متجر X / إنستغرام"
                        className="w-full rounded-DEFAULT bg-surface-container/90 border border-outline/60 px-3 py-2 text-body-sm text-ink focus:outline-none focus:border-primary"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Calculated Profit Per Unit Banner */}
                <div
                  className={`rounded-md p-3.5 border flex items-center justify-between ${
                    liveModalProfit >= 0
                      ? "bg-success/10 border-success/25 text-success-text"
                      : "bg-danger/10 border-danger/25 text-danger-text"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="material-symbols-outlined text-[18px]"
                      aria-hidden="true"
                    >
                      {liveModalProfit >= 0 ? "trending_up" : "warning"}
                    </span>
                    <div>
                      <p className="font-label text-label-md">
                        صافي الربح المتوقع لكل قطعة
                      </p>
                      <p className="font-body text-label-sm opacity-85 tabular-nums">
                        {liveModalPrice.toFixed(2)} د.أ (بيع) −{" "}
                        {liveModalCost.toFixed(2)} د.أ (شراء)
                      </p>
                    </div>
                  </div>
                  <div className="text-left">
                    <p className="font-headline text-title-lg font-bold tabular-nums">
                      {liveModalProfit >= 0 ? "+" : ""}
                      {liveModalProfit.toFixed(2)} د.أ
                    </p>
                    <span className="font-label text-label-sm tabular-nums">
                      هامش {liveModalMargin.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <label className="inline-flex items-center justify-between rounded-md bg-surface-container/70 border border-outline/40 px-3.5 py-2.5 cursor-pointer">
                  <span className="font-label text-label-md text-ink">
                    تفعيل المنتج في ردود بوت إنستغرام تلقائياً
                  </span>
                  <input
                    type="checkbox"
                    checked={botActive}
                    onChange={(e) => setBotActive(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="w-9 h-5 rounded-full bg-outline peer-checked:bg-success relative transition-colors after:content-[''] after:absolute after:top-0.5 after:right-0.5 after:w-4 after:h-4 after:rounded-full after:bg-surface-container after:transition-transform peer-checked:after:-translate-x-4" />
                </label>

                <div className="flex items-center gap-2.5 pt-1">
                  <motion.button
                    type="submit"
                    disabled={uploadingImage}
                    whileTap={reduced ? undefined : { scale: 0.97 }}
                    className="flex-1 rounded-full bg-primary text-on-primary py-3 font-label text-label-lg shadow-sm hover:bg-charcoal transition-colors disabled:opacity-60"
                  >
                    {editingProduct ? "حفظ التعديلات" : "إضافة المنتج"}
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-full bg-surface-container/80 border border-outline/50 px-5 py-3 font-label text-label-md text-ink hover:bg-surface-container transition-colors"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
