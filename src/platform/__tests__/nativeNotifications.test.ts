import { afterEach, describe, expect, it, vi } from "vitest";
import {
  REMINDER_CHANNEL_ID,
  REMINDER_CHANNEL_NAME,
  REMINDER_NOTIFICATION_ID,
} from "../../core/mobileConfig";
import {
  cancelStudyReminder,
  refreshStudyReminder,
} from "../../lib/studyReminders";
import { useAppStore } from "../../store/useAppStore";
import { resetPlatformAdapter, setPlatformAdapter } from "../index";
import {
  createNativeNotificationPort,
  createNativePlatformAdapter,
} from "../native";

afterEach(() => {
  resetPlatformAdapter();
  useAppStore.getState().setAuthUser(null);
  vi.restoreAllMocks();
});

describe("NativeNotificationPort & study reminder coordinator", () => {
  it("creates Android channel 'Pengingat belajar' (default importance, no vibration), schedules inexact daily repeat, and forwards tap action", async () => {
    const actionListeners: Array<(a: { notification?: { extra?: Record<string, unknown> } }) => void> = [];
    const pluginMock = {
      checkPermissions: vi.fn(async () => ({ display: "granted" })),
      requestPermissions: vi.fn(async () => ({ display: "granted" })),
      createChannel: vi.fn(async () => {}),
      schedule: vi.fn(async () => ({ notifications: [{ id: REMINDER_NOTIFICATION_ID }] })),
      cancel: vi.fn(async () => {}),
      addListener: vi.fn(async (_ev: "localNotificationActionPerformed", cb: (a: { notification?: { extra?: Record<string, unknown> } }) => void) => {
        actionListeners.push(cb);
        return { remove: vi.fn(async () => {}) };
      }),
    };

    const port = createNativeNotificationPort(pluginMock);
    const scheduled = await port.schedule({
      id: REMINDER_NOTIFICATION_ID,
      title: "Pengingat belajar GoRaku",
      body: "Ada 23 kartu menunggu. Mulai sesi singkat?",
      at: new Date(2026, 11, 9, 19, 0, 0),
      repeatingDaily: { hour: 19, minute: 0 },
      channelId: REMINDER_CHANNEL_ID,
      extra: { route: "/review" },
    });

    expect(scheduled).toBe(true);
    expect(pluginMock.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        id: REMINDER_CHANNEL_ID,
        name: REMINDER_CHANNEL_NAME,
        importance: 3,
        vibration: false,
      }),
    );
    expect(pluginMock.schedule).toHaveBeenCalledWith({
      notifications: [
        expect.objectContaining({
          id: REMINDER_NOTIFICATION_ID,
          channelId: REMINDER_CHANNEL_ID,
          body: "Ada 23 kartu menunggu. Mulai sesi singkat?",
          schedule: {
            on: { hour: 19, minute: 0 },
            repeats: true,
            allowWhileIdle: false,
          },
        }),
      ],
    });

    const tappedExtras: Record<string, unknown>[] = [];
    const unsub = port.onAction?.((extra) => tappedExtras.push(extra));
    await Promise.resolve();
    actionListeners.forEach((cb) => cb({ notification: { extra: { route: "/review" } } }));
    expect(tappedExtras).toEqual([{ route: "/review" }]);
    unsub?.();
  });

  it("never prompts for permission during background refresh; only prompts on explicit user action", async () => {
    let permissionState = "prompt";
    const pluginMock = {
      checkPermissions: vi.fn(async () => ({ display: permissionState })),
      requestPermissions: vi.fn(async () => {
        permissionState = "granted";
        return { display: permissionState };
      }),
      createChannel: vi.fn(async () => {}),
      schedule: vi.fn(async () => ({})),
      cancel: vi.fn(async () => {}),
      addListener: vi.fn(async () => ({ remove: vi.fn(async () => {}) })),
    };

    const baseNative = createNativePlatformAdapter();
    setPlatformAdapter({
      ...baseNative,
      notifications: createNativeNotificationPort(pluginMock),
    });

    useAppStore.getState().setAuthUser({ name: "Hana", email: "hana@goraku.invalid", level: "N3" });
    useAppStore.getState().updateSettings({ remind: true, time: "19:00" });

    // Background refresh (no requestPermissionIfPrompt) MUST NOT nag/request permission
    const bgRes = await refreshStudyReminder();
    expect(bgRes.scheduled).toBe(false);
    expect(pluginMock.requestPermissions).not.toHaveBeenCalled();
    expect(pluginMock.schedule).not.toHaveBeenCalled();

    // Explicit user toggle DOES request permission and schedules daily reminder
    const userRes = await refreshStudyReminder({ requestPermissionIfPrompt: true });
    expect(pluginMock.requestPermissions).toHaveBeenCalledTimes(1);
    expect(userRes.scheduled).toBe(true);
    expect(pluginMock.schedule).toHaveBeenCalledTimes(1);

    // Cancel on sign-out / toggle-off
    await cancelStudyReminder();
    expect(pluginMock.cancel).toHaveBeenCalledWith({
      notifications: [{ id: REMINDER_NOTIFICATION_ID }],
    });
  });

  it("does not schedule or nag when Android notification permission is denied", async () => {
    const pluginMock = {
      checkPermissions: vi.fn(async () => ({ display: "denied" })),
      requestPermissions: vi.fn(async () => ({ display: "denied" })),
      createChannel: vi.fn(async () => {}),
      schedule: vi.fn(async () => ({})),
      cancel: vi.fn(async () => {}),
      addListener: vi.fn(async () => ({ remove: vi.fn(async () => {}) })),
    };

    const baseNative = createNativePlatformAdapter();
    setPlatformAdapter({
      ...baseNative,
      notifications: createNativeNotificationPort(pluginMock),
    });
    useAppStore.getState().setAuthUser({ name: "Hana", email: "hana@goraku.invalid", level: "N3" });

    const res = await refreshStudyReminder({
      requestPermissionIfPrompt: true,
      overrideEnabled: true,
      overrideTime: "19:00",
    });
    expect(res.scheduled).toBe(false);
    expect(res.permission).toBe("denied");
    expect(pluginMock.requestPermissions).not.toHaveBeenCalled();
    expect(pluginMock.schedule).not.toHaveBeenCalled();
  });
});
