import { afterEach, describe, expect, it } from "vitest";
import { getAppTheme, initAppTheme, setAppTheme, toggleAppTheme } from "../theme";
import { platform } from "../../platform";

afterEach(() => {
  platform.storage.removeItem("goraku.ui.theme");
  initAppTheme();
});

describe("theme (Aizome Washi / Sumi-Ai)", () => {
  it("defaults to light and persists dark/light toggles via platform.storage", () => {
    expect(initAppTheme()).toBe("light");
    expect(getAppTheme()).toBe("light");

    expect(toggleAppTheme()).toBe("dark");
    expect(getAppTheme()).toBe("dark");
    expect(platform.storage.getItem("goraku.ui.theme")).toBe("dark");

    setAppTheme("light");
    expect(getAppTheme()).toBe("light");
    expect(platform.storage.getItem("goraku.ui.theme")).toBe("light");
  });

  it("updates <meta name='theme-color'> when document is present", () => {
    if (typeof document === "undefined") return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement("meta");
      meta.name = "theme-color";
      document.head.appendChild(meta);
    }
    try {
      setAppTheme("dark");
      expect(meta.content).toBe("#0B1320");
      setAppTheme("light");
      expect(meta.content).toBe("#12284A");
    } finally {
      if (created) meta.remove();
    }
  });
});
