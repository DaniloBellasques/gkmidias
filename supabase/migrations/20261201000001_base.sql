-- GK Mídias — base: extensões, tipos e auxiliares
create extension if not exists btree_gist;
create extension if not exists pgcrypto;

create type public.staff_role as enum ('owner', 'operator', 'editor');
create type public.item_kind as enum ('service', 'product', 'package', 'addon');
create type public.price_model as enum ('fixed', 'per_athlete', 'per_hour');
create type public.coverage_format as enum ('package', 'single');
create type public.order_status as enum ('requested', 'awaiting_deposit', 'confirmed', 'completed', 'declined', 'cancelled');
create type public.travel_status as enum ('ok', 'pending', 'out_of_area');
create type public.payment_kind as enum ('deposit', 'balance', 'other');
create type public.payment_status as enum ('pending', 'confirmed', 'failed', 'refunded', 'expired');
create type public.event_status as enum ('hold', 'confirmed', 'done', 'cancelled');
create type public.production_stage as enum (
  'contract_confirmed', 'event_scheduled', 'event_done', 'in_production',
  'in_editing', 'finished', 'ready_for_delivery', 'delivered'
);
create type public.relationship as enum ('mae', 'pai', 'avo', 'tutor_legal', 'outro_responsavel');
create type public.media_kind as enum ('photo', 'video');

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Equipe (vinculada ao Supabase Auth)
create table public.staff (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users (id) on delete set null,
  name text not null,
  role public.staff_role not null default 'operator',
  whatsapp text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger staff_touch before update on public.staff for each row execute function public.touch_updated_at();

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and active);
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and active and role = 'owner');
$$;

create or replace function public.current_staff_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.staff where user_id = auth.uid() and active;
$$;
