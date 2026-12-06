import { supabase } from "../lib/supabase";

const MAX_DIMENSION = 800;
const TARGET_MAX_BYTES = 150 * 1024; // 150 KB
const QUALITY_STEPS = [0.82, 0.72, 0.62, 0.5, 0.4];

interface CompressedResult {
  blob: Blob;
  contentType: "image/webp" | "image/jpeg";
  ext: "webp" | "jpg";
  sizeBytes: number;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("تعذّر قراءة ملف الصورة. يرجى اختيار صورة صالحة."));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: "image/webp" | "image/jpeg",
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function encodeCanvasUnderLimit(
  img: HTMLImageElement,
  maxDim: number
): Promise<CompressedResult> {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("تعذّر تهيئة ضاغط الصور في المتصفح.");
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  // Prefer WebP; fall back to JPEG if browser cannot encode WebP
  const probe = await canvasToBlob(canvas, "image/webp", 0.8);
  const contentType: "image/webp" | "image/jpeg" =
    probe && probe.type === "image/webp" ? "image/webp" : "image/jpeg";
  const ext: "webp" | "jpg" = contentType === "image/webp" ? "webp" : "jpg";

  let lastBlob: Blob | null = null;
  for (const quality of QUALITY_STEPS) {
    const blob = await canvasToBlob(canvas, contentType, quality);
    if (!blob) continue;
    lastBlob = blob;
    if (blob.size <= TARGET_MAX_BYTES) {
      return { blob, contentType, ext, sizeBytes: blob.size };
    }
  }

  if (!lastBlob) {
    throw new Error("تعذّر ضغط الصورة.");
  }

  return { blob: lastBlob, contentType, ext, sizeBytes: lastBlob.size };
}

export async function compressProductImage(
  file: File
): Promise<CompressedResult> {
  if (!file.type.startsWith("image/")) {
    throw new Error("يرجى اختيار ملف صورة (JPEG أو PNG أو WebP).");
  }

  const img = await loadImage(file);
  let result = await encodeCanvasUnderLimit(img, MAX_DIMENSION);

  if (result.sizeBytes > TARGET_MAX_BYTES) {
    result = await encodeCanvasUnderLimit(img, 600);
  }

  return result;
}

export async function uploadCompressedProductImage(
  file: File,
  storeId: string
): Promise<{ publicUrl: string; sizeKb: number }> {
  const compressed = await compressProductImage(file);
  const randomSuffix = Math.random().toString(36).slice(2, 10);
  const storagePath = `${storeId}/${Date.now()}-${randomSuffix}.${compressed.ext}`;

  const { error: uploadErr } = await supabase.storage
    .from("product-images")
    .upload(storagePath, compressed.blob, {
      contentType: compressed.contentType,
      cacheControl: "31536000",
      upsert: false,
    });

  if (uploadErr) {
    throw new Error(`فشل رفع الصورة إلى التخزين: ${uploadErr.message}`);
  }

  const { data } = supabase.storage
    .from("product-images")
    .getPublicUrl(storagePath);

  if (!data?.publicUrl) {
    throw new Error("تعذّر الحصول على الرابط العام للصورة.");
  }

  return {
    publicUrl: data.publicUrl,
    sizeKb: Math.max(1, Math.round(compressed.sizeBytes / 1024)),
  };
}
