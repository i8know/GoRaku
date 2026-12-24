import { useEffect, useState } from "react";
import { platform } from "../platform";

export type AppTheme = "light" | "dark";

const THEME_STORAGE_KEY = "goraku.ui.theme";
const listeners = new Set<(theme: AppTheme) => void>();

let currentTheme: AppTheme = "light";

function readStoredTheme(): AppTheme {
  try {
    const raw = platform.storage.getItem(THEME_STORAGE_KEY);
    if (raw === "dark" || raw === "light") return raw;
  } catch {
    // Abaikan kegagalan baca penyimpanan
  }
  return "light";
}

function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

export function initAppTheme(): AppTheme {
  currentTheme = readStoredTheme();
  applyThemeToDocument(currentTheme);
  return currentTheme;
}

export function getAppTheme(): AppTheme {
  return currentTheme;
}

export function setAppTheme(theme: AppTheme): void {
  currentTheme = theme;
  applyThemeToDocument(theme);
  try {
    platform.storage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Abaikan kegagalan tulis penyimpanan
  }
  for (const fn of listeners) {
    fn(theme);
  }
}

export function toggleAppTheme(): AppTheme {
  const next: AppTheme = currentTheme === "dark" ? "light" : "dark";
  setAppTheme(next);
  return next;
}

export function useAppTheme(): [AppTheme, (theme: AppTheme) => void, () => AppTheme] {
  const [theme, setThemeState] = useState<AppTheme>(() => currentTheme);

  useEffect(() => {
    setThemeState(currentTheme);
    listeners.add(setThemeState);
    return () => {
      listeners.delete(setThemeState);
    };
  }, []);

  return [theme, setAppTheme, toggleAppTheme];
}
