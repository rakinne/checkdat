// server.ts
import { createKravaPlatformClient } from "@kravalabs/api-client";

// The app key is server-side only — it never leaves this module.
// (Falls back to process.env.KRAVA_APP_KEY automatically.)
const krava = createKravaPlatformClient({
  appKey: process.env.KRAVA_APP_KEY,
});

// Map your user id (Postgres, Clerk, Supabase, whatever) → an encrypted
// Krava userToken that is safe to hand to the browser/client.
export async function provisionUserToken(externalUserId: string): Promise<string> {
  const { userToken } = await krava.users.getOrCreate(externalUserId);
  return userToken;
}
