import { createClient } from "@supabase/supabase-js";

// Browser Supabase client. The anon key is browser-safe by design; the
// service-role key never reaches the client. RLS enforces per-user access.
const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    "Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Add them to .env.local.",
  );
}

export const supabase = createClient(url, anonKey);
