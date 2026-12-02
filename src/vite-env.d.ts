/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __APP_COMMIT__: string;

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  readonly VITE_CAPTCHA_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*/zip.js" {
  const content: any;
  export default content;
  export const BlobReader: any;
  export const BlobWriter: any;
  export const TextWriter: any;
  export const ZipReader: any;
  export const configure: any;
}
