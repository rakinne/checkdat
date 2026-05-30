-- checkdat ⇄ Krava identity mapping + per-user chat-thread persistence.
--
-- Privacy model: checkdat stores only opaque ids. The "checkdat ID" is
-- auth.users.id (the value we send to Krava as externalUserId — never an email).
-- The "Krava ID" is Krava's opaque userId. No PII and no message content here;
-- Krava holds the encrypted identity + messages.

-- ---------------------------------------------------------------------------
-- krava_identities — opaque mapping only. Written ONLY by the Edge Function
-- (service role).
--
-- DECISION (Codex [P1]): we do NOT persist the Krava userToken. It is the
-- user's own encryption key; a stored copy is replayable from any DB / backup /
-- service-role access. The token re-mints for free on every load via
-- users.getOrCreate / users.session, so this table keeps only the mapping —
-- there is no replayable secret at rest.
-- ---------------------------------------------------------------------------
create table public.krava_identities (
  checkdat_id      uuid primary key references auth.users (id) on delete cascade,
  krava_user_id    text unique,                 -- Krava's opaque userId (from users.getOrCreate)
  token_issued_at  timestamptz,                 -- last mint time (bookkeeping only; no token stored)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.krava_identities enable row level security;
-- No client policies: service-role-only. RLS deny-by-default means the anon /
-- authenticated roles read nothing here. Holds opaque ids only.

-- ---------------------------------------------------------------------------
-- chats — per-user conversation-thread pointers (user chose "persist per user").
-- No message bodies: Krava stores the AES-256-GCM-encrypted messages. We keep
-- only the Krava chatId so a thread can be resumed across logins.
-- Client-writable under RLS (holds no secrets / PII).
-- ---------------------------------------------------------------------------
create table public.chats (
  chat_id      text primary key,                -- Krava chatId
  checkdat_id  uuid not null references auth.users (id) on delete cascade,
  title        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.chats enable row level security;

-- A user may read only their own threads.
create policy "own chats: select"
  on public.chats for select to authenticated
  using (checkdat_id = auth.uid());

-- A user may insert only rows owned by themselves.
create policy "own chats: insert"
  on public.chats for insert to authenticated
  with check (checkdat_id = auth.uid());

-- A user may update only their own rows AND cannot reassign ownership.
-- The `with check` is REQUIRED (Codex [P1]): `using` alone would let a user
-- rewrite checkdat_id to another user's uuid on update and plant chat_id
-- pointers under the victim's account. `with check` pins ownership.
create policy "own chats: update"
  on public.chats for update to authenticated
  using (checkdat_id = auth.uid())
  with check (checkdat_id = auth.uid());

-- Helpful index for "resume my most recent thread".
create index chats_checkdat_id_updated_at_idx
  on public.chats (checkdat_id, updated_at desc);

-- Keep updated_at fresh on chats.
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create trigger trg_chats_touch
  before update on public.chats
  for each row execute function public.touch_updated_at();

create trigger trg_krava_identities_touch
  before update on public.krava_identities
  for each row execute function public.touch_updated_at();
