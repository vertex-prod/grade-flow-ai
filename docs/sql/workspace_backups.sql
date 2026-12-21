-- Cloud backup storage for GradeFlow (run once in Supabase Dashboard -> SQL Editor).
-- One row per signed-in account. The app encrypts the backup in the browser before uploading,
-- so this table only ever holds ciphertext; the passphrase never reaches the database.
-- Creating the table is skipped when it already exists; grants and policies are rebuilt.

create table if not exists public.workspace_backups (
  user_id uuid primary key references auth.users (id) on delete cascade,
  payload text not null,
  updated_at timestamptz not null default now(),
  constraint workspace_backups_payload_size check (octet_length(payload) between 1 and 30 * 1024 * 1024)
);

comment on table public.workspace_backups is 'Encrypted GradeFlow backup files (ciphertext only), one row per account.';

alter table public.workspace_backups enable row level security;

revoke all on table public.workspace_backups from public, anon, authenticated;
grant select, insert, update, delete on table public.workspace_backups to authenticated;

drop policy if exists "Read own backup" on public.workspace_backups;
create policy "Read own backup"
  on public.workspace_backups for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Create own backup" on public.workspace_backups;
create policy "Create own backup"
  on public.workspace_backups for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Update own backup" on public.workspace_backups;
create policy "Update own backup"
  on public.workspace_backups for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Delete own backup" on public.workspace_backups;
create policy "Delete own backup"
  on public.workspace_backups for delete
  to authenticated
  using ((select auth.uid()) = user_id);
