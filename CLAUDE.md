# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

checkdat is a Supabase-Auth + Krava chat app. Users sign in with Supabase Auth; an encrypted AI chat identity is provisioned for them in Krava. The product property is privacy: Krava holds the user's real identity and AES-256-GCM-encrypts all messages, so checkdat's own Postgres stores only opaque ids — no PII, no message bodies, no token at rest.

## Three runtimes, one repo

This repo mixes three execution environments. Knowing which file runs where is the key to not breaking things:

1. **Browser SPA** — `src/**` (Vite + React + TS). Typechecked by `tsconfig.app.json` (DOM, `jsx: react-jsx`, `moduleResolution: bundler`, `@/* → src/*`). Only `VITE_`-prefixed env vars are visible here.
2. **Node scripts** — `server.ts`, `chat.ts` (run via `node --experimental-strip-types`). Typechecked by the root `tsconfig.json` (NodeNext). These are dev/smoke-test helpers, **not** the production path — `server.ts`'s `provisionUserToken` needs `KRAVA_APP_KEY` and must never be reached from the browser.
3. **Deno Edge Function** — `supabase/functions/krava-session/index.ts`. Runs on Supabase, not Node. Not covered by either tsconfig (editor may flag `Deno` as undefined — that is expected, not a real error). This is the production server.

There is no single typecheck that covers all three; run the relevant one (see Commands).

## The trust boundary (read before touching auth/token flow)

`KRAVA_APP_KEY` is the only true secret and lives **only** in the `krava-session` Edge Function's secrets. The browser never sees it. Data flow:

```
Browser (anon key + user's Supabase JWT)
  src/App.tsx          on session → getKravaToken(session.access_token)
  src/lib/krava.ts     POST {SUPABASE_URL}/functions/v1/krava-session, Authorization: Bearer <JWT>
        ↓
krava-session (holds KRAVA_APP_KEY, verify_jwt=true)
  supabase.auth.getUser()             → checkdat id = auth.users.id
  platform.users.getOrCreate(user.id) → { userId (Krava id), userToken }
  upsert public.krava_identities (service role)   ← mapping only, NO token
  return { userToken }
        ↓
Browser streams chat DIRECTLY against Krava (CORS):
  src/lib/kravaChatStream.ts  POST https://krava.io/api/platform/chat, Bearer <userToken>
```

Two ids, kept separate by design: **checkdat id** = Supabase `auth.users.id` (sent to Krava as `externalUserId` — it is an opaque uuid, never an email); **Krava id** = Krava's opaque `userId`. They are linked in `public.krava_identities`.

Non-obvious invariants:
- **Never persist the Krava `userToken`.** It is the user's own encryption key; a copy at rest is replayable. It re-mints for free every load, so `krava_identities` stores only `(checkdat_id, krava_user_id, token_issued_at)`. Don't add a token column.
- **`userToken` is short-lived.** `streamKravaChat` retries once on a 401 via the `onUnauthorized` callback, which re-mints through `App`'s `refreshKravaToken`. Preserve this path when editing the chat flow.
- **chatId threading is a best-effort assumption.** Krava's exact chatId field/header is unconfirmed; `kravaChatStream.ts` captures several shapes (`x-chat-id`/`chat-id` header, or `chatId`/`chat_id`/`id` in the SSE JSON). Verify against a live response before relying on it.
- The platform-chat SSE format (`data: {json}` with `.text` deltas, `[DONE]` sentinel) is **different** from the Krava SDK's `parseAgentChatStream` (Anthropic-format). The browser path uses the former; do not swap in the SDK parser.

## RLS model (Postgres)

Defined in `supabase/migrations/`:
- `krava_identities` — **service-role-only**, RLS deny-by-default (no client policies). Written only by the Edge Function.
- `chats` — client-writable (per-user thread pointers; holds Krava chatIds, no message bodies). Every policy is scoped to `auth.uid()`. The UPDATE policy **must** keep its `WITH CHECK (checkdat_id = auth.uid())` — `USING` alone lets a user reassign row ownership.

## Commands

```bash
npm run dev          # Vite dev server on http://localhost:5173
npm run build        # tsc -p tsconfig.app.json && vite build
npm run typecheck    # tsc — typecheck Node scripts (server.ts, chat.ts, vite.config.ts)
npm run typecheck:app # tsc -p tsconfig.app.json — typecheck the browser SPA (src/**)
npm run migrate      # supabase db push (apply migrations to the linked project)
npm run doctor       # verify Krava integration end-to-end (needs KRAVA_APP_KEY)
npm run chat         # Node smoke test of the Krava platform-chat stream
```

There is no test framework configured. `doctor` and `chat` are the integration smoke tests.

## Supabase CLI on this machine

`brew install supabase` fails (outdated Command Line Tools). Use **`npx --yes supabase@latest <cmd>`** instead. Drive it non-interactively by sourcing `.env.local` and exporting `SUPABASE_DB_PASSWORD="$SUPABASE_POSTGRES_PASSWORD"`; auth uses `SUPABASE_ACCESS_TOKEN` from the env.

Deploy the Edge Function with `--use-api` (server-side bundling, avoids the Docker requirement; plain deploy / `functions download` can hang):
```bash
npx --yes supabase@latest functions deploy krava-session --use-api
```
The function keeps `verify_jwt=true` (do not pass `--no-verify-jwt`). Its CORS `Access-Control-Allow-Headers` must include `apikey` (the client sends it) or the browser blocks the POST.

## Environment

`.env.local` (git-ignored) holds: `KRAVA_APP_KEY`, `KRAVA_BASE_URL`, `SUPABASE_POSTGRES_PASSWORD`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_URL`, `SUPABASE_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_KRAVA_TOKEN_FUNCTION` (= `krava-session`). Only `VITE_`-prefixed vars reach the browser bundle — keep server secrets unprefixed.

For local sign-in to work, the Supabase Auth redirect allow-list must include the dev origin (`http://localhost:5173`); otherwise magic links fall back to `site_url` and the session never reaches the running app.

## Gotchas

- Node is 22.9; Vite 7 wants ≥22.12 and prints a warning but builds fine.
- `app.js` is a vestigial Krava starter snippet (undefined `supabaseUser`), superseded by `server.ts`. Not part of the app.
