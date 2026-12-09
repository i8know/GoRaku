import { LocalNotifications } from "@capacitor/local-notifications";
import type { PluginListenerHandle } from "@capacitor/core";
import {
  AIZOME_KON_HEX,
  REMINDER_CHANNEL_DESCRIPTION,
  REMINDER_CHANNEL_ID,
  REMINDER_CHANNEL_NAME,
} from "../../core/mobileConfig";
import type {
  NotificationPermissionState,
  NotificationPort,
  NotificationScheduleOptions,
} from "../ports";

export interface NativeLocalNotificationsPlugin {
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  createChannel(channel: {
    id: string;
    name: string;
    description?: string;
    importance?: 1 | 2 | 3 | 4 | 5;
    vibration?: boolean;
  }): Promise<void>;
  schedule(options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
      smallIcon?: string;
      iconColor?: string;
      autoCancel?: boolean;
      extra?: Record<string, unknown>;
      schedule: {
        at?: Date;
        on?: { hour: number; minute: number };
        repeats?: boolean;
        allowWhileIdle?: boolean;
      };
    }>;
  }): Promise<unknown>;
  cancel(options: { notifications: Array<{ id: number }> }): Promise<void>;
  addListener(
    eventName: "localNotificationActionPerformed",
    listenerFunc: (action: { notification?: { extra?: Record<string, unknown> } }) => void,
  ): Promise<PluginListenerHandle>;
}

function mapPermission(raw: string | undefined): NotificationPermissionState {
  if (raw === "granted") return "granted";
  if (raw === "denied") return "denied";
  return "prompt";
}

/**
 * Native Capacitor Android local notifications adapter.
 *
 * - Never schedules exact alarms (`allowWhileIdle: false`, no `SCHEDULE_EXACT_ALARM`).
 * - Checks permission before calling `schedule` so background refreshes never silently
 *   trigger Android's runtime permission prompt without explicit user action.
 * - Uses Android channel "Pengingat belajar" with default importance (3) and no sound spam.
 */
export function createNativeNotificationPort(
  plugin: NativeLocalNotificationsPlugin = LocalNotifications as unknown as NativeLocalNotificationsPlugin,
): NotificationPort {
  let channelReady = false;

  const ensureChannel = async (): Promise<void> => {
    if (channelReady) return;
    try {
      await plugin.createChannel({
        id: REMINDER_CHANNEL_ID,
        name: REMINDER_CHANNEL_NAME,
        description: REMINDER_CHANNEL_DESCRIPTION,
        importance: 3, // IMPORTANCE_DEFAULT (calm notification, no high-priority sound spam)
        vibration: false,
      });
      channelReady = true;
    } catch {
      // Ignore if called outside Android container
    }
  };

  return {
    async getPermission(): Promise<NotificationPermissionState> {
      try {
        const status = await plugin.checkPermissions();
        return mapPermission(status?.display);
      } catch {
        return "unsupported";
      }
    },

    async requestPermission(): Promise<Exclude<NotificationPermissionState, "prompt">> {
      try {
        const status = await plugin.requestPermissions();
        return status?.display === "granted" ? "granted" : "denied";
      } catch {
        return "unsupported";
      }
    },

    ensureChannel,

    async schedule(options: NotificationScheduleOptions): Promise<boolean> {
      try {
        const status = await plugin.checkPermissions();
        if (status?.display !== "granted") {
          return false;
        }
        await ensureChannel();
        // Cancel existing reminder with the same ID before scheduling updated count/time.
        await plugin.cancel({ notifications: [{ id: options.id }] }).catch(() => {});

        const schedule = options.repeatingDaily
          ? {
              on: {
                hour: options.repeatingDaily.hour,
                minute: options.repeatingDaily.minute,
              },
              repeats: true,
              allowWhileIdle: false,
            }
          : {
              at: options.at,
              repeats: false,
              allowWhileIdle: false,
            };

        await plugin.schedule({
          notifications: [
            {
              id: options.id,
              title: options.title,
              body: options.body,
              channelId: options.channelId ?? REMINDER_CHANNEL_ID,
              smallIcon: "ic_stat_goraku",
              iconColor: AIZOME_KON_HEX,
              autoCancel: true,
              extra: options.extra,
              schedule,
            },
          ],
        });
        return true;
      } catch {
        return false;
      }
    },

    async cancel(id: number): Promise<void> {
      try {
        await plugin.cancel({ notifications: [{ id }] });
      } catch {
        // Ignore if notification was already cancelled or outside Android container
      }
    },

    onAction(listener: (extra: Record<string, unknown>) => void): () => void {
      let disposed = false;
      let handle: PluginListenerHandle | null = null;

      void plugin
        .addListener("localNotificationActionPerformed", (action) => {
          if (disposed) return;
          const extra =
            action?.notification?.extra && typeof action.notification.extra === "object"
              ? action.notification.extra
              : {};
          listener(extra);
        })
        .then((h) => {
          if (disposed) {
            void h.remove().catch(() => {});
          } else {
            handle = h;
          }
        })
        .catch(() => {});

      return () => {
        disposed = true;
        if (handle) {
          void handle.remove().catch(() => {});
          handle = null;
        }
      };
    },
  };
}
