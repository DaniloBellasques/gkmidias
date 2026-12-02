-- GK Mídia — eventos públicos, equipes e campeonatos (Etapa 2)
-- Só acrescenta tabelas. Nada das migrações anteriores é alterado.
-- "events" (agenda interna de coberturas) continua separado de "public_events" (páginas do site).

create type public.publish_status as enum ('draft', 'published');

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  short_name text,
  city text,
  sport text,
  crest_path text,
  instagram text,
  description text,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger teams_touch before update on public.teams for each row execute function public.touch_updated_at();

create table public.championships (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  season text,
  sport text,
  organizer text,
  description text,
  cover_media_id uuid references public.media_assets (id) on delete set null,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger championships_touch before update on public.championships for each row execute function public.touch_updated_at();

create table public.public_events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  sport text,
  category text,
  starts_at timestamptz not null,
  venue_name text,
  city text,
  championship_id uuid references public.championships (id) on delete set null,
  home_team_id uuid references public.teams (id) on delete set null,
  away_team_id uuid references public.teams (id) on delete set null,
  description text,
  cover_media_id uuid references public.media_assets (id) on delete set null,
  -- compra de fotos avulsas: link oficial do álbum na Banlek
  banlek_album_url text check (banlek_album_url is null or banlek_album_url ~ '^https://'),
  -- cobertura interna ligada (opcional); nunca exposta ao público
  order_id uuid references public.orders (id) on delete set null,
  status public.publish_status not null default 'draft',
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (home_team_id is null or away_team_id is null or home_team_id <> away_team_id)
);
create index public_events_starts_idx on public.public_events (status, starts_at desc);
create index public_events_champ_idx on public.public_events (championship_id);
create index public_events_home_idx on public.public_events (home_team_id);
create index public_events_away_idx on public.public_events (away_team_id);
create trigger public_events_touch before update on public.public_events for each row execute function public.touch_updated_at();

create or replace function public.stamp_published_at() returns trigger
language plpgsql as $$
begin
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end $$;
create trigger public_events_published before insert or update on public.public_events for each row execute function public.stamp_published_at();

-- Fotos e vídeos da galeria de cada evento
create table public.event_media (
  event_id uuid not null references public.public_events (id) on delete cascade,
  media_id uuid not null references public.media_assets (id) on delete cascade,
  sort integer not null default 0,
  primary key (event_id, media_id)
);
create index event_media_sort_idx on public.event_media (event_id, sort);

create trigger audit_public_events after insert or update or delete on public.public_events for each row execute function public.audit();

-- ---------------------------------------------------------------- segurança
do $$
declare t text;
begin
  foreach t in array array['teams', 'championships', 'public_events', 'event_media'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy staff_all on public.%I for all to authenticated using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

grant select on public.teams, public.championships, public.event_media to anon;
-- eventos: colunas liberadas uma a uma; order_id (pedido interno) fica de fora
grant select (id, slug, title, sport, category, starts_at, venue_name, city, championship_id, home_team_id, away_team_id,
  description, cover_media_id, banlek_album_url, status, published_at, created_at, updated_at) on public.public_events to anon;

create policy public_read on public.teams for select to anon, authenticated using (is_public);
create policy public_read on public.championships for select to anon, authenticated using (is_public);
create policy public_read on public.public_events for select to anon, authenticated using (status = 'published');
create policy public_read on public.event_media for select to anon, authenticated using (
  exists (select 1 from public.public_events e where e.id = event_id and e.status = 'published')
  and exists (select 1 from public.media_assets m where m.id = media_id and m.is_public)
);

-- funções desta migração: ninguém executa diretamente (triggers rodam por conta própria)
revoke execute on function public.stamp_published_at() from public, anon, authenticated;
