import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkArchitectureBoundaries } from "../checkArchitectureBoundaries.mjs";

function makeTempProject(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "goraku-arch-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  return dir;
}

describe("M0 architecture boundary check", () => {
  it("rejects direct imports of src/platform/web or src/platform/native outside src/platform", () => {
    const root = makeTempProject({
      "src/pages/Demo.tsx": 'import { webStorage } from "../platform/web/storage";\nexport const x = webStorage;\n',
      "src/lib/Foo.ts": 'export const load = () => import("../platform/native/index");\n',
      "src/platform/index.ts": 'import { webStorage } from "./web/storage";\nexport const s = webStorage;\n',
    });
    try {
      const res = checkArchitectureBoundaries({ rootDir: root, allowlist: new Set() });
      expect(res.ok).toBe(false);
      expect(res.violations.map((v) => `${v.file}:${v.rule}`)).toEqual([
        "src/lib/Foo.ts:no-direct-platform-adapter-import",
        "src/pages/Demo.tsx:no-direct-platform-adapter-import",
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects browser globals and framework/platform imports inside src/core", () => {
    const root = makeTempProject({
      "src/core/pureOk.ts": "export const add = (a: number, b: number) => a + b;\n",
      "src/core/badGlobal.ts": "export const read = () => window.localStorage.getItem('x');\n",
      "src/core/badImport.ts": 'import Dexie from "dexie";\nimport { create } from "zustand";\nexport { Dexie, create };\n',
    });
    try {
      const res = checkArchitectureBoundaries({ rootDir: root, allowlist: new Set() });
      expect(res.ok).toBe(false);
      expect(res.violations.some((v) => v.file === "src/core/badGlobal.ts" && v.rule === "pure-core-no-browser-global")).toBe(true);
      expect(res.violations.some((v) => v.file === "src/core/badImport.ts" && v.rule === "pure-core-no-framework-import")).toBe(true);
      expect(res.violations.some((v) => v.file === "src/core/pureOk.ts")).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects unmigrated browser APIs outside src/platform unless allowlisted", () => {
    const root = makeTempProject({
      "src/pages/Bad.tsx": [
        "const a = localStorage.getItem('k');",
        "const b = window.location.origin;",
        "const c = URL.createObjectURL(new Blob());",
        "const d = window.confirm('ok?');",
        "export const el = '<input type=\"file\" />';",
        "export { a, b, c, d };",
      ].join("\n"),
      "src/platform/web/ok.ts": "export const read = () => localStorage.getItem('k');\n",
    });
    try {
      const res = checkArchitectureBoundaries({ rootDir: root, allowlist: new Set() });
      expect(res.ok).toBe(false);
      const rules = new Set(res.violations.map((v) => v.rule));
      expect(rules.has("no-direct-localStorage")).toBe(true);
      expect(rules.has("no-direct-window-location")).toBe(true);
      expect(rules.has("no-direct-createObjectURL")).toBe(true);
      expect(rules.has("no-native-dialogs")).toBe(true);
      expect(rules.has("no-direct-file-input")).toBe(true);
      expect(res.violations.some((v) => v.file.startsWith("src/platform/"))).toBe(false);

      const allowed = checkArchitectureBoundaries({
        rootDir: root,
        allowlist: new Set(["src/pages/Bad.tsx"]),
      });
      expect(allowed.ok).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
