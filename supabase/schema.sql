-- IKSPI KERASAKTI: skema awal PostgreSQL untuk Supabase.
-- Jalankan sekali pada proyek Supabase baru melalui SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(), name text not null unique,
  address text, is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.members (
  id uuid primary key default gen_random_uuid(), location_id uuid not null references public.locations(id),
  member_no text unique, full_name text not null, photo_url text, address text, whatsapp text,
  join_date date default current_date, belt_level text, status text not null default 'aktif' check(status in ('aktif','nonaktif','keluar')),
  created_at timestamptz not null default now()
);
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique, full_name text not null,
  role text not null check(role in ('ketua_pusat','admin_pusat','pengurus_lokasi','pelatih','bendahara','anggota')),
  location_id uuid references public.locations(id), member_id uuid unique references public.members(id),
  is_active boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(), location_id uuid not null references public.locations(id),
  title text not null default 'Latihan rutin', meeting_date date not null, starts_at time,
  created_by uuid references public.profiles(id), created_at timestamptz not null default now(), unique(location_id,meeting_date,title)
);
create table if not exists public.attendance (
  id uuid primary key default gen_random_uuid(), meeting_id uuid not null references public.meetings(id) on delete cascade,
  member_id uuid not null references public.members(id), status text not null check(status in ('hadir','izin','sakit','alfa')),
  notes text, recorded_by uuid references public.profiles(id), created_at timestamptz not null default now(), unique(meeting_id,member_id)
);
create table if not exists public.dues (
  id uuid primary key default gen_random_uuid(), meeting_id uuid not null references public.meetings(id),
  member_id uuid not null references public.members(id), amount integer not null default 2000 check(amount >= 0),
  paid_amount integer not null default 0 check(paid_amount >= 0),
  remaining_amount integer generated always as (greatest(amount-paid_amount,0)) stored,
  created_at timestamptz not null default now(), unique(meeting_id,member_id), check(paid_amount <= amount)
);
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(), dues_id uuid not null references public.dues(id),
  amount integer not null check(amount > 0), method text not null check(method in ('tunai','transfer','ewallet')),
  paid_at timestamptz not null default now(), receipt_url text, note text,
  received_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(), location_id uuid references public.locations(id),
  title text not null, body text not null, is_priority boolean not null default false,
  published_at timestamptz default now(), created_by uuid references public.profiles(id)
);
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(), location_id uuid references public.locations(id),
  title text not null, event_type text, description text, starts_at timestamptz not null,
  responsible_person text, created_by uuid references public.profiles(id)
);
create table if not exists public.gallery (
  id uuid primary key default gen_random_uuid(), location_id uuid references public.locations(id),
  title text not null, media_url text not null, media_type text not null check(media_type in ('foto','video')),
  category text, description text, uploaded_by uuid references public.profiles(id),
  approval_status text not null default 'menunggu' check(approval_status in ('menunggu','disetujui','ditolak')),
  approved_by uuid references public.profiles(id), created_at timestamptz not null default now()
);
create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references public.members(id),
  event_name text not null, achievement text, medal text check(medal in ('emas','perak','perunggu') or medal is null),
  event_date date, certificate_url text, photo_url text, notes text, created_by uuid references public.profiles(id)
);
create table if not exists public.audit_logs (
  id bigint generated always as identity primary key, actor_id uuid references public.profiles(id),
  action text not null, table_name text not null, record_id text, details jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.current_role() returns text language sql stable security definer set search_path=public as $$
  select role from public.profiles where id=auth.uid() and is_active=true limit 1;
$$;
create or replace function public.current_location() returns uuid language sql stable security definer set search_path=public as $$
  select location_id from public.profiles where id=auth.uid() and is_active=true limit 1;
$$;
create or replace function public.is_central() returns boolean language sql stable security definer set search_path=public as $$
  select coalesce(public.current_role() in ('ketua_pusat','admin_pusat'),false);
$$;
create or replace function public.can_access_location(target uuid) returns boolean language sql stable security definer set search_path=public as $$
  select public.is_central() or (target is not null and target=public.current_location());
$$;

alter table public.locations enable row level security;
alter table public.members enable row level security;
alter table public.profiles enable row level security;
alter table public.meetings enable row level security;
alter table public.attendance enable row level security;
alter table public.dues enable row level security;
alter table public.payments enable row level security;
alter table public.announcements enable row level security;
alter table public.events enable row level security;
alter table public.gallery enable row level security;
alter table public.achievements enable row level security;
alter table public.audit_logs enable row level security;

-- Profiles: pengguna melihat profil sendiri; pengurus pusat dapat mengelola semua; pengurus lokasi melihat profil pada lokasinya.
create policy profiles_read on public.profiles for select to authenticated using (id=auth.uid() or public.is_central() or public.can_access_location(location_id));
-- Profil/peran tidak boleh diubah sendiri oleh pengguna; perubahan profil dilakukan admin melalui proses server yang tervalidasi.
create policy profiles_central_manage on public.profiles for all to authenticated using (public.is_central()) with check (public.is_central());

create policy locations_read on public.locations for select to authenticated using (public.is_central() or id=public.current_location());
create policy locations_central_manage on public.locations for all to authenticated using (public.is_central()) with check (public.is_central());

create policy members_read on public.members for select to authenticated using (public.is_central() or public.can_access_location(location_id) or id=(select member_id from public.profiles where id=auth.uid()));
create policy members_local_manage on public.members for all to authenticated using (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id))) with check (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id)));

create policy meetings_read on public.meetings for select to authenticated using (public.can_access_location(location_id));
create policy meetings_manage on public.meetings for all to authenticated using (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id))) with check (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id)));

create policy attendance_read on public.attendance for select to authenticated using (exists(select 1 from public.meetings m where m.id=meeting_id and public.can_access_location(m.location_id)) or member_id=(select member_id from public.profiles where id=auth.uid()));
create policy attendance_manage on public.attendance for all to authenticated using (public.is_central() or (public.current_role() in ('pengurus_lokasi','pelatih') and exists(select 1 from public.meetings m where m.id=meeting_id and public.can_access_location(m.location_id)))) with check (public.is_central() or (public.current_role() in ('pengurus_lokasi','pelatih') and exists(select 1 from public.meetings m where m.id=meeting_id and public.can_access_location(m.location_id))));

create policy dues_read on public.dues for select to authenticated using (exists(select 1 from public.meetings m where m.id=meeting_id and public.can_access_location(m.location_id)) or member_id=(select member_id from public.profiles where id=auth.uid()));
create policy dues_manage on public.dues for all to authenticated using (public.is_central() or (public.current_role()='bendahara' and exists(select 1 from public.meetings m where m.id=meeting_id and public.can_access_location(m.location_id)))) with check (public.is_central() or (public.current_role()='bendahara' and exists(select 1 from public.meetings m where m.id=meeting_id and public.can_access_location(m.location_id))));

create policy payments_read on public.payments for select to authenticated using (exists(select 1 from public.dues d join public.meetings m on m.id=d.meeting_id where d.id=dues_id and public.can_access_location(m.location_id)) or exists(select 1 from public.dues d where d.id=dues_id and d.member_id=(select member_id from public.profiles where id=auth.uid())));
create policy payments_manage on public.payments for all to authenticated using (public.is_central() or (public.current_role()='bendahara' and exists(select 1 from public.dues d join public.meetings m on m.id=d.meeting_id where d.id=dues_id and public.can_access_location(m.location_id)))) with check (public.is_central() or (public.current_role()='bendahara' and exists(select 1 from public.dues d join public.meetings m on m.id=d.meeting_id where d.id=dues_id and public.can_access_location(m.location_id))));

create policy announcements_read on public.announcements for select to authenticated using (location_id is null or public.can_access_location(location_id));
create policy announcements_manage on public.announcements for all to authenticated using (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id))) with check (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id)));
create policy events_read on public.events for select to authenticated using (location_id is null or public.can_access_location(location_id));
create policy events_manage on public.events for all to authenticated using (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id))) with check (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id)));
create policy gallery_read on public.gallery for select to authenticated using (approval_status='disetujui' or public.is_central() or public.can_access_location(location_id));
create policy gallery_upload on public.gallery for insert to authenticated with check (uploaded_by=auth.uid() and (location_id is null or public.can_access_location(location_id)));
create policy gallery_moderate on public.gallery for update to authenticated using (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id))) with check (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location(location_id)));
create policy achievements_read on public.achievements for select to authenticated using (public.is_central() or exists(select 1 from public.members m where m.id=member_id and public.can_access_location(m.location_id)) or member_id=(select member_id from public.profiles where id=auth.uid()));
create policy achievements_manage on public.achievements for all to authenticated using (public.is_central() or (public.current_role() in ('pengurus_lokasi','pelatih') and exists(select 1 from public.members m where m.id=member_id and public.can_access_location(m.location_id)))) with check (public.is_central() or (public.current_role() in ('pengurus_lokasi','pelatih') and exists(select 1 from public.members m where m.id=member_id and public.can_access_location(m.location_id))));
create policy audit_read on public.audit_logs for select to authenticated using (public.is_central() or (public.current_role()='pengurus_lokasi' and public.can_access_location((details->>'location_id')::uuid)));
