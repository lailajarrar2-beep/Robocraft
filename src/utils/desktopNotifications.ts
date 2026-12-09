import { supabase } from "../lib/supabase";

const DESKTOP_NOTIF_STORAGE_KEY = "dokkan_desktop_notifications_enabled";
export const DOKKAN_NAVIGATE_EVENT = "dokkan:navigate";

export type DesktopPermissionState =
  | "granted"
  | "denied"
  | "default"
  | "unsupported";

export function isDesktopNotificationSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getDesktopNotificationPermission(): DesktopPermissionState {
  if (!isDesktopNotificationSupported()) return "unsupported";
  return window.Notification.permission;
}

export function getDesktopNotificationsPreference(): boolean {
  if (typeof window === "undefined") return true;
  const raw = window.localStorage.getItem(DESKTOP_NOTIF_STORAGE_KEY);
  return raw === null ? true : raw === "true";
}

export function setDesktopNotificationsPreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    DESKTOP_NOTIF_STORAGE_KEY,
    enabled ? "true" : "false"
  );
}

export async function requestDesktopNotificationPermission(): Promise<DesktopPermissionState> {
  if (!isDesktopNotificationSupported()) return "unsupported";
  try {
    const result = await window.Notification.requestPermission();
    if (result === "granted") {
      setDesktopNotificationsPreference(true);
    }
    return result;
  } catch {
    return window.Notification.permission;
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeToBackgroundWebPush(
  storeId: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      error: "المتصفح لا يدعم إشعارات الخلفية (Web Push).",
    };
  }

  const vapidPublicKey = (
    import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
  )?.trim();
  if (!vapidPublicKey) {
    return {
      ok: false,
      error: "مفتاح إشعارات الخلفية (VAPID) غير مضبوط في البيئة.",
    };
  }

  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }

    const subJson = subscription.toJSON();
    const endpoint = subJson.endpoint;
    const p256dh = subJson.keys?.p256dh;
    const auth = subJson.keys?.auth;

    if (!endpoint || !p256dh || !auth) {
      return {
        ok: false,
        error: "تعذّر استخراج مفاتيح اشتراك الإشعارات من المتصفح.",
      };
    }

    const { error: upsertErr } = await supabase
      .from("push_subscriptions")
      .upsert(
        {
          store_id: storeId,
          user_id: userId,
          endpoint,
          p256dh,
          auth,
        },
        { onConflict: "endpoint" }
      );

    if (upsertErr) {
      return {
        ok: false,
        error: `تعذّر حفظ اشتراك إشعارات الخلفية: ${upsertErr.message}`,
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : "تعذّر تفعيل اشتراك إشعارات الخلفية.",
    };
  }
}

export async function unsubscribeFromBackgroundWebPush(): Promise<void> {
  if (!isWebPushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const endpoint = subscription.endpoint;
      await supabase
        .from("push_subscriptions")
        .delete()
        .eq("endpoint", endpoint);
      await subscription.unsubscribe();
    }
  } catch {
    // Non-blocking cleanup
  }
}

export async function triggerTestBackgroundWebPush(): Promise<{
  ok: boolean;
  sent?: number;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    sent?: number;
    reason?: string;
    error?: string;
  }>("send-web-push", {
    body: {
      mode: "test",
      title: "إشعار تجريبي — دكان AI",
      body: "إشعارات الخلفية تعمل بنجاح! ستصلك تنبيهات الطلبات والرسائل حتى عند إغلاق التطبيق.",
      route: "/orders",
      tag: "dokkan-test-push",
    },
  });

  if (error || !data?.ok) {
    return {
      ok: false,
      error: data?.error || error?.message || "تعذّر إرسال إشعار الخلفية.",
    };
  }

  return { ok: true, sent: data.sent ?? 0 };
}

export interface DesktopNotificationPayload {
  title: string;
  body: string;
  route: "/orders" | "/inbox" | "/";
  tag?: string;
}

const recentForegroundTags = new Map<string, number>();
const FOREGROUND_DEDUP_WINDOW_MS = 10_000;

export async function hasActiveBackgroundWebPushSubscription(): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return false;
    const subscription = await registration.pushManager.getSubscription();
    return Boolean(subscription?.endpoint);
  } catch {
    return false;
  }
}

export async function showForegroundNotificationIfNoWebPush(
  payload: DesktopNotificationPayload
): Promise<boolean> {
  // When Web Push (sw.js) is subscribed, it already delivers the OS notification
  // for incoming messages and orders — skip foreground new Notification() to prevent duplicates.
  if (await hasActiveBackgroundWebPushSubscription()) {
    return false;
  }
  return showDesktopNotification(payload);
}

export function showDesktopNotification(
  payload: DesktopNotificationPayload
): boolean {
  if (!isDesktopNotificationSupported()) return false;
  if (window.Notification.permission !== "granted") return false;
  if (!getDesktopNotificationsPreference()) return false;

  const dedupKey = payload.tag || `${payload.title}|${payload.body}|${payload.route}`;
  const now = Date.now();
  const prevTs = recentForegroundTags.get(dedupKey);
  if (prevTs && now - prevTs < FOREGROUND_DEDUP_WINDOW_MS) {
    return false;
  }
  recentForegroundTags.set(dedupKey, now);
  if (recentForegroundTags.size > 50) {
    for (const [k, ts] of recentForegroundTags.entries()) {
      if (now - ts >= FOREGROUND_DEDUP_WINDOW_MS) {
        recentForegroundTags.delete(k);
      }
    }
  }

  try {
    const notif = new window.Notification(payload.title, {
      body: payload.body,
      icon: "/icons/dukkan-icon-192.png",
      badge: "/icons/dukkan-icon-192.png",
      dir: "rtl",
      lang: "ar",
      tag: dedupKey,
    });

    notif.onclick = () => {
      window.focus();
      window.dispatchEvent(
        new CustomEvent(DOKKAN_NAVIGATE_EVENT, {
          detail: { route: payload.route },
        })
      );
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
