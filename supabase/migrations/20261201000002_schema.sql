-- GK Mídias — tabelas
-- Dinheiro sempre em centavos (integer/bigint). Nada de float para valores.

-- Configurações gerais (linha única)
create table public.settings (
  id boolean primary key default true check (id),
  business_name text not null default 'GK Mídias',
  whatsapp text,
  instagram text,
  email text,
  banlek_url text,
  min_lead_days integer not null default 1 check (min_lead_days >= 0),
  default_event_minutes integer not null default 120 check (default_event_minutes > 0),
  deposit_link_hours integer not null default 48 check (deposit_link_hours > 0),
  updated_at timestamptz not null default now()
);
create trigger settings_touch before update on public.settings for each row execute function public.touch_updated_at();

-- Deslocamento (linha única). Campos nulos = ainda não configurado → deslocamento "a calcular".
create table public.travel_settings (
  id boolean primary key default true check (id),
  base_address text,
  base_lat double precision,
  base_lng double precision,
  per_km_cents integer check (per_km_cents >= 0),
  free_km numeric(6,1) not null default 0 check (free_km >= 0),
  min_fee_cents integer not null default 0 check (min_fee_cents >= 0),
  round_trip boolean not null default true,
  max_km numeric(6,1) check (max_km > 0),
  updated_at timestamptz not null default now()
);
create trigger travel_settings_touch before update on public.travel_settings for each row execute function public.touch_updated_at();

-- Exceções por cidade (ex.: cidade-base isenta ou com taxa fixa)
create table public.travel_exceptions (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  city text not null,
  state char(2) not null,
  fixed_fee_cents integer not null check (fixed_fee_cents >= 0),
  active boolean not null default true,
  unique (city, state)
);

-- Cotação de deslocamento: gravada SÓ pela Edge Function de rotas (service role),
-- com a distância real do provedor. O cliente nunca informa a distância.
create table public.travel_quotes (
  id uuid primary key default gen_random_uuid(),
  address text not null,
  city text,
  state char(2),
  lat double precision not null,
  lng double precision not null,
  one_way_km numeric(7,1) not null check (one_way_km >= 0),
  one_way_minutes integer not null check (one_way_minutes >= 0),
  provider text not null default 'openrouteservice',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '2 hours'
);

-- Catálogo: serviços, produtos, pacotes e adicionais
create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),
  kind public.item_kind not null,
  name text not null,
  slug text not null unique,
  description text,
  category text,
  image_path text,
  model public.price_model not null default 'fixed',
  unit_cents integer not null check (unit_cents >= 0),
  min_charge_cents integer check (min_charge_cents >= 0),
  duration_minutes integer check (duration_minutes > 0),
  coverage_format public.coverage_format, -- para pacotes de cobertura: package/single
  iphone_option boolean not null default false,
  active boolean not null default true,
  is_public boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger catalog_items_touch before update on public.catalog_items for each row execute function public.touch_updated_at();

-- Quais adicionais valem para quais itens
create table public.item_addons (
  item_id uuid not null references public.catalog_items (id) on delete cascade,
  addon_id uuid not null references public.catalog_items (id) on delete cascade,
  primary key (item_id, addon_id)
);

create table public.sports (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  categories text[] not null default '{}',
  active boolean not null default true,
  sort integer not null default 0
);

-- Clientes e atletas
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  whatsapp text not null,
  email text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index customers_whatsapp_idx on public.customers (whatsapp);
create trigger customers_touch before update on public.customers for each row execute function public.touch_updated_at();

create table public.athletes (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  birth_date date,
  jersey_number text,
  team text,
  sport text,
  category text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger athletes_touch before update on public.athletes for each row execute function public.touch_updated_at();

create table public.customer_athletes (
  customer_id uuid not null references public.customers (id) on delete cascade,
  athlete_id uuid not null references public.athletes (id) on delete cascade,
  relationship text,
  primary key (customer_id, athlete_id)
);

-- Pedidos (preços copiados no momento do pedido)
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  access_token_hash text not null,
  customer_id uuid not null references public.customers (id),
  status public.order_status not null default 'requested',
  format public.coverage_format not null,
  sport text not null,
  category text not null,
  team text not null,
  opponent text,
  championship text not null,
  venue_name text not null,
  address text not null,
  event_date date not null,
  start_time time not null,
  duration_minutes integer not null check (duration_minutes > 0),
  athletes_count integer check (athletes_count > 0),
  travel_quote_id uuid references public.travel_quotes (id),
  travel_status public.travel_status not null,
  travel_one_way_km numeric(7,1),
  travel_one_way_minutes integer,
  items_subtotal_cents integer not null check (items_subtotal_cents >= 0),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  discount_reason text,
  discount_authorized_by uuid references public.staff (id),
  travel_cents integer not null default 0 check (travel_cents >= 0),
  total_cents integer not null check (total_cents >= 0),
  deposit_cents integer not null check (deposit_cents >= 0),
  balance_cents integer not null check (balance_cents >= 0),
  customer_notes text,
  internal_notes text,
  banlek_album_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deposit_cents + balance_cents = total_cents),
  check (total_cents = items_subtotal_cents - discount_cents + travel_cents)
);
create index orders_status_idx on public.orders (status);
create index orders_event_date_idx on public.orders (event_date);
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  catalog_item_id uuid references public.catalog_items (id) on delete set null,
  parent_id uuid references public.order_items (id) on delete cascade,
  name text not null,
  detail text not null,
  model public.price_model not null,
  unit_cents integer not null,
  quantity integer not null check (quantity > 0),
  athletes integer,
  hours numeric(4,1),
  amount_cents integer not null check (amount_cents >= 0),
  sort integer not null default 0
);

create table public.order_athletes (
  order_id uuid not null references public.orders (id) on delete cascade,
  athlete_id uuid not null references public.athletes (id) on delete cascade,
  primary key (order_id, athlete_id)
);

create table public.order_status_history (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  from_status public.order_status,
  to_status public.order_status not null,
  note text,
  changed_by uuid references public.staff (id),
  changed_at timestamptz not null default now()
);

-- Agenda
create table public.events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid unique references public.orders (id) on delete cascade,
  title text not null,
  status public.event_status not null default 'hold',
  -- período ocupado = deslocamento de ida + jogo + deslocamento de volta
  period tstzrange not null,
  hold_expires_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not isempty(period))
);
create index events_period_idx on public.events using gist (period);
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();

create table public.event_staff (
  event_id uuid not null references public.events (id) on delete cascade,
  staff_id uuid not null references public.staff (id) on delete cascade,
  period tstzrange not null, -- cópia do período do evento (mantida por trigger)
  active boolean not null default true,
  primary key (event_id, staff_id),
  -- a mesma pessoa não pode estar em dois eventos ao mesmo tempo
  exclude using gist (staff_id with =, period with &&) where (active)
);

-- Bloqueios manuais: staff_id nulo = empresa inteira
create table public.availability_blocks (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references public.staff (id) on delete cascade,
  period tstzrange not null,
  reason text,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  check (not isempty(period))
);
create index availability_blocks_period_idx on public.availability_blocks using gist (period);

-- Pagamentos (só o webhook do provedor muda para confirmed)
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete restrict,
  kind public.payment_kind not null,
  amount_cents integer not null check (amount_cents > 0),
  status public.payment_status not null default 'pending',
  provider text not null,
  provider_payment_id text,
  pix_copy_paste text,
  pix_qr_base64 text,
  checkout_url text,
  expires_at timestamptz,
  confirmed_at timestamptz,
  manual_note text, -- pagamento registrado manualmente pela equipe (ex.: dinheiro)
  registered_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, provider_payment_id)
);
create index payments_order_idx on public.payments (order_id);
create trigger payments_touch before update on public.payments for each row execute function public.touch_updated_at();

-- Eventos de webhook (idempotência: o mesmo aviso duas vezes não paga duas vezes)
create table public.payment_events (
  id bigint generated always as identity primary key,
  provider text not null,
  provider_event_id text not null,
  provider_payment_id text,
  payload jsonb not null,
  processed_at timestamptz,
  result text,
  received_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);

-- Produção e entrega
create table public.deliverables (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  stage public.production_stage not null default 'contract_confirmed',
  notes text,
  updated_at timestamptz not null default now()
);
create trigger deliverables_touch before update on public.deliverables for each row execute function public.touch_updated_at();

create table public.deliverable_stage_history (
  id bigint generated always as identity primary key,
  deliverable_id uuid not null references public.deliverables (id) on delete cascade,
  from_stage public.production_stage,
  to_stage public.production_stage not null,
  note text,
  changed_by uuid references public.staff (id),
  changed_at timestamptz not null default now()
);

create table public.delivery_links (
  id uuid primary key default gen_random_uuid(),
  deliverable_id uuid not null references public.deliverables (id) on delete cascade,
  label text not null,
  url text not null check (url ~ '^https://'),
  visible_to_customer boolean not null default false,
  created_at timestamptz not null default now()
);

-- Portfólio, galeria, hero
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  kind public.media_kind not null,
  storage_path text not null unique,
  poster_path text,
  width integer,
  height integer,
  alt text not null default '',
  caption text,
  sport text,
  event_label text,
  event_date date,
  athlete_id uuid references public.athletes (id) on delete set null,
  -- rótulo público do atleta (ex.: "Nº 10 · Sub-13"); só preencher com autorização de divulgação
  athlete_label text,
  is_public boolean not null default false,
  featured boolean not null default false, -- aparece em Melhores momentos
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create index media_public_idx on public.media_assets (is_public, sort);

create table public.hero_slides (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media_assets (id) on delete cascade,
  headline text not null,
  subline text,
  focal_x numeric(4,3) not null default 0.5 check (focal_x between 0 and 1),
  focal_y numeric(4,3) not null default 0.5 check (focal_y between 0 and 1),
  active boolean not null default true,
  sort integer not null default 0
);

-- Autorização de imagem (LGPD). Visível só para a equipe.
create table public.consent_terms (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  title text not null,
  body_markdown text not null,
  legal_reviewed boolean not null default false,
  published_at timestamptz,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index consent_terms_one_active on public.consent_terms (active) where active;

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  protocol text not null unique,
  term_id uuid not null references public.consent_terms (id),
  guardian_name text not null,
  guardian_cpf text not null,
  guardian_relationship public.relationship not null,
  guardian_email text not null,
  guardian_whatsapp text not null,
  operational_consent boolean not null check (operational_consent),
  marketing_consent boolean not null,
  marketing_revoked_at timestamptz,
  user_agent text,
  signed_at timestamptz not null default now()
);

create table public.consent_athletes (
  id uuid primary key default gen_random_uuid(),
  consent_id uuid not null references public.consent_records (id) on delete cascade,
  athlete_id uuid references public.athletes (id) on delete set null,
  name text not null,
  birth_date date,
  team text,
  jersey_number text
);

-- Notificações (fila; enviadas pela Edge Function `notify`)
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders (id) on delete cascade,
  channel text not null default 'whatsapp',
  audience text not null check (audience in ('customer', 'staff')),
  template text not null,
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_status_idx on public.notifications (status, created_at);

-- Auditoria
create table public.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id text,
  action text not null,
  actor uuid,
  old_data jsonb,
  new_data jsonb,
  at timestamptz not null default now()
);

create or replace function public.audit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (table_name, row_id, action, actor, old_data, new_data)
  values (
    tg_table_name,
    coalesce((case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end) ->> 'id', ''),
    tg_op,
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger audit_catalog after insert or update or delete on public.catalog_items for each row execute function public.audit();
create trigger audit_orders after update or delete on public.orders for each row execute function public.audit();
create trigger audit_payments after insert or update or delete on public.payments for each row execute function public.audit();
create trigger audit_travel_settings after update on public.travel_settings for each row execute function public.audit();
create trigger audit_events after insert or update or delete on public.events for each row execute function public.audit();
