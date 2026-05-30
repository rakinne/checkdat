// supabase/functions/krava-session/index.ts
//
// Mints a short-lived Krava userToken for the signed-in Supabase user and
// persists the checkdat-ID <-> Krava-ID mapping. The KRAVA_APP_KEY lives only
// in this function's secrets and never reaches the browser.
//
// Flow: verify the caller's Supabase JWT -> user.id (checkdat ID) -> mint a
// Krava token via getOrCreate(user.id) -> upsert the opaque mapping (no token
// stored) -> return { userToken }.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createKravaPlatformClient } from "https://esm.sh/@kravalabs/api-client@0.2.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // Must include `apikey` (and x-client-info) or the browser's preflight blocks
  // the POST: supabase-js / our fetch send those headers.
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const platform = createKravaPlatformClient({
  baseUrl: "https://krava.io",
  appKey: Deno.env.get("KRAVA_APP_KEY"),
});

// Service-role client for the identity upsert. Bypasses RLS; the service-role
// key is injected into Edge Functions automatically and never leaves the server.
const admin = createClient(
  Deno.env.get("SUPABASE_URL"),
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  { auth: { persistSession: false } },
);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  // Verify the caller's Supabase JWT -> checkdat user id.
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL"),
    Deno.env.get("SUPABASE_ANON_KEY"),
    { global: { headers: { Authorization: req.headers.get("Authorization") } } },
  );
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return new Response("Unauthorized", { status: 401, headers: cors });
  }

  // Mint a fresh Krava token. user.id (the checkdat ID) is the opaque
  // externalUserId we hand Krava -- never PII. userId is Krava's opaque handle.
  const { userId, userToken } = await platform.users.getOrCreate(user.id);

  // Persist the checkdat-ID <-> Krava-ID mapping (no token stored). Best-effort:
  // a DB hiccup must not block returning the token the client needs.
  const { error: upsertError } = await admin.from("krava_identities").upsert(
    {
      checkdat_id: user.id,
      krava_user_id: userId,
      token_issued_at: new Date().toISOString(),
    },
    { onConflict: "checkdat_id" },
  );
  if (upsertError) {
    console.error("krava_identities upsert failed:", upsertError);
  }

  return Response.json({ userToken }, { headers: cors });
});
