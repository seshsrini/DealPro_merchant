-- Force / suggest app updates (consumer + merchant Android apps).
--
-- Each app reads its row at start-up and whenever it comes back to the foreground
-- (components/UpdateGate.tsx) and compares it with its own versionCode
-- (seconds since epoch, see releases/RELEASES.md):
--   versionCode <  min_version_code    -> blocking "Update required" screen
--   versionCode <  latest_version_code -> dismissible "Update available" prompt
-- 0 disables a check. Raise min_version_code only AFTER that release is fully
-- rolled out on Google Play, or users are told to update before Play offers it.
--
--   update public.app_versions set min_version_code = 1796211015, updated_at = now() where app = 'consumer';
--
-- Same file in both repos (DealPro_Staging, DealPro_merchant); one table serves both apps.

create table if not exists public.app_versions (
  app                 text        primary key check (app in ('consumer', 'merchant')),
  min_version_code    bigint      not null default 0,
  latest_version_code bigint      not null default 0,
  updated_at          timestamptz not null default now()
);

alter table public.app_versions enable row level security;

drop policy if exists "app_versions are readable by everyone" on public.app_versions;
create policy "app_versions are readable by everyone"
  on public.app_versions for select
  to anon, authenticated
  using (true);

grant select on public.app_versions to anon, authenticated;

insert into public.app_versions (app) values ('consumer'), ('merchant')
on conflict (app) do nothing;
