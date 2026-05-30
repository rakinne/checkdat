// getKravaToken — the client half of the trust boundary.
//
// The browser CANNOT call Krava's platform-users API directly: that needs the
// KRAVA_APP_KEY, which is server-only. Instead we call our deployed Supabase
// Edge Function (which holds the app key), passing the user's Supabase access
// token to prove identity. The function verifies the JWT, maps the user to
// Krava, and returns a short-lived userToken that IS browser-safe.
//
// The deployed function is `krava-session`: it verifies the Supabase JWT via
// supabase.auth.getUser(), calls krava.users.getOrCreate(user.id), and returns
// `{ userToken }`. Confirmed against the live deployment. Override the name with
// VITE_KRAVA_TOKEN_FUNCTION if it is ever renamed.
const FUNCTION_NAME =
  import.meta.env.VITE_KRAVA_TOKEN_FUNCTION ?? "krava-session";

export async function getKravaToken(accessToken: string): Promise<string> {
  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${FUNCTION_NAME}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    throw new Error(`getKravaToken failed (${res.status})`);
  }

  const data = (await res.json()) as { userToken?: string };
  if (!data.userToken) {
    throw new Error("Edge Function response did not include userToken");
  }
  return data.userToken;
}
