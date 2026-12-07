import type {
  NotificationPermissionState,
  NotificationPort,
  NotificationScheduleOptions,
} from "../ports";

/**
 * Web notification adapter.
 * Safe no-op fallback when the browser Notification API is unavailable or scheduling is unsupported.
 */
export function createWebNotificationPort(): NotificationPort {
  return {
    async getPermission(): Promise<NotificationPermissionState> {
      if (typeof Notification === "undefined") return "unsupported";
      if (Notification.permission === "default") return "prompt";
      return Notification.permission;
    },

    async requestPermission(): Promise<Exclude<NotificationPermissionState, "prompt">> {
      if (typeof Notification === "undefined") return "unsupported";
      try {
        const res = await Notification.requestPermission();
        return res === "granted" ? "granted" : "denied";
      } catch {
        return "denied";
      }
    },

    async schedule(_options: NotificationScheduleOptions): Promise<boolean> {
      // Persistent scheduled local notifications require a native adapter (M1).
      return false;
    },

    async cancel(_id: number): Promise<void> {
      // No-op on web.
    },
  };
}
