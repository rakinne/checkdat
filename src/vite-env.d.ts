/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  // Name of the deployed Supabase Edge Function that mints Krava tokens.
  readonly VITE_KRAVA_TOKEN_FUNCTION?: string;
  readonly VITE_KRAVA_BASE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
