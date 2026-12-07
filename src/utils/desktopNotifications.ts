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

export interface DesktopNotificationPayload {
  title: string;
  body: string;
  route: "/orders" | "/inbox" | "/";
  tag?: string;
}

export function showDesktopNotification(
  payload: DesktopNotificationPayload
): boolean {
  if (!isDesktopNotificationSupported()) return false;
  if (window.Notification.permission !== "granted") return false;
  if (!getDesktopNotificationsPreference()) return false;

  try {
    const notif = new window.Notification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      dir: "rtl",
      lang: "ar",
      tag: payload.tag,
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
