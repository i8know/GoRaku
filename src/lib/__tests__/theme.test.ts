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
});
