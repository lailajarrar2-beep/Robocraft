import type { Order } from "../types";

export interface InvoiceExportTotals {
  subtotal: number;
  deliveryFee: number;
  total: number;
}

function sanitizeSpreadsheetCell(value: string | null | undefined): string {
  const str = String(value ?? "").replace(/\r?\n/g, " ");
  return /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
}

export async function exportOrderInvoiceExcel(
  order: Order,
  totals: InvoiceExportTotals,
  storeName: string
): Promise<void> {
  // Dynamic import keeps xlsx completely out of the initial app bundle
  const XLSX = await import("xlsx");

  const paymentLabel =
    order.paymentMethod === "cod" ? "الدفع عند الاستلام" : "تحويل CliQ";

  const rows: (string | number)[][] = [
    [sanitizeSpreadsheetCell(`فاتورة طلب — ${storeName || "دكان AI"}`)],
    [],
    [
      "رقم الفاتورة",
      sanitizeSpreadsheetCell(`#${order.orderNumber}`),
      "التاريخ",
      sanitizeSpreadsheetCell(order.displayDate),
    ],
    [
      "طريقة الدفع",
      paymentLabel,
      "الوقت",
      sanitizeSpreadsheetCell(order.displayTime),
    ],
    [],
    ["بيانات العميل"],
    [
      "اسم العميل",
      sanitizeSpreadsheetCell(order.customerName),
      "رقم الهاتف",
      sanitizeSpreadsheetCell(order.customerPhone),
    ],
    [
      "المحافظة",
      sanitizeSpreadsheetCell(order.customerCity),
      "العنوان",
      sanitizeSpreadsheetCell(order.customerAddress),
    ],
    [],
    ["المنتج", "الكمية", "سعر الوحدة (د.أ)", "الإجمالي (د.أ)"],
    ...order.items.map((item) => [
      sanitizeSpreadsheetCell(item.productName),
      item.quantity,
      Number(item.unitPrice.toFixed(2)),
      Number((item.unitPrice * item.quantity).toFixed(2)),
    ]),
    [],
    ["", "", "المجموع الفرعي (د.أ)", Number(totals.subtotal.toFixed(2))],
    [
      "",
      "",
      sanitizeSpreadsheetCell(`رسوم التوصيل (${order.customerCity})`),
      Number(totals.deliveryFee.toFixed(2)),
    ],
    ["", "", "الإجمالي النهائي (د.أ)", Number(totals.total.toFixed(2))],
  ];

  const ws = XLSX.utils.aoa_to_sheet(rows);

  // Set clean column widths for Arabic text & currency values
  ws["!cols"] = [
    { wch: 28 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
  ];

  // Enable Right-To-Left worksheet layout in Excel
  (ws as unknown as { "!views"?: Array<{ rightToLeft: boolean }> })["!views"] = [
    { rightToLeft: true },
  ];

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, "فاتورة الطلب");

  const safeNumber = order.orderNumber.replace(/[^A-Za-z0-9_-]/g, "");
  XLSX.writeFile(wb, `DokkanAI-Invoice-${safeNumber || "order"}.xlsx`);
}
