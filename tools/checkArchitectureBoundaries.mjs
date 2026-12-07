/**
 * Enforces M0 architectural boundaries for GoRaku:
 * 1. Code outside `src/platform/` must never import `src/platform/web` or `src/platform/native` directly.
 * 2. Code inside `src/core/` must stay pure (no DOM/browser globals, React, zustand, Dexie, or platform imports).
 * 3. Code outside `src/platform/` must not call migrated browser APIs directly (allowlist shrinks to 0 in M0).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const Q = String.fromCharCode(34, 39);

/**
 * Temporary allowlist of legacy browser-coupled files scheduled for migration in M0 Task 1.
 * Every entry here should be removed as its call site migrates onto `src/platform`.
 */
export const DEFAULT_BROWSER_API_ALLOWLIST = new Set([
  "src/components/CardEditorModal.tsx",
  "src/components/DictionaryManagerModal.tsx",
  "src/components/ErrorBoundary.tsx",
  "src/components/ImportDeckModal.tsx",
  "src/components/Layout.tsx",
  "src/components/MangaManageModal.tsx",
  "src/components/MangaOcrPanel.tsx",
  "src/components/ReaderPopup.tsx",
  "src/components/jlpt/AudioCheckModal.tsx",
  "src/components/jlpt/ExtraMaterialsModal.tsx",
  "src/lib/accountData.ts",
  "src/lib/apkg.ts",
  "src/lib/deckCards.ts",
  "src/lib/deckDb.ts",
  "src/lib/diagnostics.ts",
  "src/lib/legacyAdoption.ts",
  "src/lib/mangaPageCache.ts",
  "src/lib/ocr/tesseractProvider.ts",
  "src/lib/reviewStorage.ts",
  "src/lib/scheduleBackup.ts",
  "src/lib/supabase.ts",
  "src/lib/sync/mediaSync.ts",
  "src/lib/sync/syncController.ts",
  "src/lib/sync/tabLock.ts",
  "src/lib/userStorageScope.ts",
  "src/pages/DeckDetail.tsx",
  "src/pages/Decks.tsx",
  "src/pages/Exam.tsx",
  "src/pages/Landing.tsx",
  "src/pages/Library.tsx",
  "src/pages/LicenseAttribution.tsx",
  "src/pages/PrivacyPolicy.tsx",
  "src/pages/Reader.tsx",
  "src/pages/Review.tsx",
  "src/pages/Settings.tsx",
  "src/store/useAppStore.ts",
]);

const DIRECT_PLATFORM_ADAPTER_IMPORT_RE =
  /(?:from\s+|import\s*\(\s*)["'][^"']*platform\/(?:web|native)(?:\/[^"']*)?["']/;

const CORE_FORBIDDEN_IMPORTS_RE =
  /(?:from\s+|import\s*\(\s*)["'](?:react|react-dom|react-router-dom|zustand|dexie|[^"']*platform(?:\/[^"']*)?)["']/;

const CORE_FORBIDDEN_GLOBALS_RE =
  /\b(?:window|document|localStorage|sessionStorage|navigator|indexedDB)\b|\bURL\.createObjectURL\b/;

const BROWSER_API_RULES = [
  {
    rule: "no-direct-localStorage",
    re: /\blocalStorage\b/,
    hint: "Use platform.storage or platform.secureStorage instead of direct localStorage.",
  },
  {
    rule: "no-direct-window-location",
    re: /\bwindow\.location\b/,
    hint: "Use platform.authRedirect / platform navigation helpers instead of window.location.",
  },
  {
    rule: "no-direct-createObjectURL",
    re: /\bURL\.createObjectURL\b|\bcreateObjectURL\b/,
    hint: "Use platform.files (saveFile / createBlobUrl) instead of URL.createObjectURL.",
  },
  {
    rule: "no-direct-file-input",
    re: new RegExp(`type=[${Q}]file[${Q}]|\\.type\\s*=\\s*[${Q}]file[${Q}]`),
    hint: "Use platform.files.pickFiles(...) instead of raw <input type=\"file\">.",
  },
  {
    rule: "no-native-dialogs",
    re: /\b(?:window\.)?(?:confirm|alert|prompt)\s*\(/,
    hint: "Use an in-app modal or toast instead of confirm/alert/prompt.",
  },
  {
    rule: "no-direct-clipboard",
    re: new RegExp(`navigator\\.clipboard|execCommand\\s*\\(\\s*[${Q}]copy[${Q}]\\s*\\)`),
    hint: "Use platform.clipboard.writeText(...) instead of direct clipboard APIs.",
  },
  {
    rule: "no-direct-matchMedia",
    re: /\bmatchMedia\b/,
    hint: "Use platform.lifecycle.matchMedia(...) instead of window.matchMedia.",
  },
  {
    rule: "no-direct-window-open",
    re: /\bwindow\.open\s*\(/,
    hint: "Use platform.authRedirect.openExternal(...) instead of window.open.",
  },
  {
    rule: "no-direct-visibilitychange",
    re: /\bvisibilitychange\b/,
    hint: "Use platform.lifecycle.subscribe(...) instead of raw visibilitychange listeners.",
  },
  {
    rule: "no-direct-online-offline",
    re: new RegExp(
      `addEventListener\\s*\\(\\s*[${Q}](?:online|offline)[${Q}]|\\bnavigator\\.onLine\\b`,
    ),
    hint: "Use platform.lifecycle.isOnline() / subscribe(...) instead of navigator.onLine.",
  },
];

function stripLineAndBlockComments(source) {
  // Replace comments with spaces while keeping line count intact for accurate reporting
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
}

function collectSourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__" || entry.name === "node_modules") continue;
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Scans `src/` for architecture boundary violations.
 *
 * @param {{ rootDir?: string, allowlist?: Set<string> }} [options]
 * @returns {{ ok: boolean, scannedCount: number, violations: Array<{ file: string, line: number, rule: string, message: string }> }}
 */
export function checkArchitectureBoundaries(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const srcDir = path.join(rootDir, "src");
  const allowlist = options.allowlist ?? DEFAULT_BROWSER_API_ALLOWLIST;
  const files = collectSourceFiles(srcDir);
  const violations = [];

  for (const absPath of files) {
    const rel = path.relative(rootDir, absPath).replace(/\\/g, "/");
    const raw = fs.readFileSync(absPath, "utf8");
    const clean = stripLineAndBlockComments(raw);
    const lines = clean.split(/\r?\n/);

    const isInsidePlatform = rel.startsWith("src/platform/");
    const isInsideCore = rel.startsWith("src/core/");

    lines.forEach((line, idx) => {
      const lineNo = idx + 1;

      // Rule 1: Never import src/platform/web or src/platform/native from outside src/platform/
      if (!isInsidePlatform && DIRECT_PLATFORM_ADAPTER_IMPORT_RE.test(line)) {
        violations.push({
          file: rel,
          line: lineNo,
          rule: "no-direct-platform-adapter-import",
          message: "Import platform capabilities only from `src/platform` (never `platform/web` or `platform/native`).",
        });
      }

      // Rule 2: src/core must remain completely pure (no browser globals, React, zustand, Dexie, platform)
      if (isInsideCore) {
        if (CORE_FORBIDDEN_IMPORTS_RE.test(line)) {
          violations.push({
            file: rel,
            line: lineNo,
            rule: "pure-core-no-framework-import",
            message: "`src/core/` must not import React, zustand, Dexie, or platform modules.",
          });
        }
        if (CORE_FORBIDDEN_GLOBALS_RE.test(line)) {
          violations.push({
            file: rel,
            line: lineNo,
            rule: "pure-core-no-browser-global",
            message: "`src/core/` must not access browser/DOM globals.",
          });
        }
      }

      // Rule 3: Migrated browser APIs must live behind src/platform/web (outside allowlist)
      if (!isInsidePlatform && !allowlist.has(rel)) {
        for (const check of BROWSER_API_RULES) {
          if (check.re.test(line)) {
            violations.push({
              file: rel,
              line: lineNo,
              rule: check.rule,
              message: check.hint,
            });
          }
        }
      }
    });
  }

  return {
    ok: violations.length === 0,
    scannedCount: files.length,
    violations,
  };
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const res = checkArchitectureBoundaries();
  if (!res.ok) {
    console.error("[checkArchitectureBoundaries] FAILED — Architecture boundary violations found:");
    for (const v of res.violations) {
      console.error(`  - ${v.file}:${v.line} [${v.rule}] ${v.message}`);
    }
    process.exit(1);
  }
  console.log(
    `[checkArchitectureBoundaries] OK — ${res.scannedCount} files checked; 0 violations (allowlist: ${DEFAULT_BROWSER_API_ALLOWLIST.size} files).`,
  );
}
