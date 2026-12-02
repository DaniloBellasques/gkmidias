-- GK Mídias — conteúdo do site editável pelo GK Studio, partidas e atletas no agendamento (02/12/2026)
-- Só acrescenta. Briefing "Redesign premium, banco de dados e integração GK Studio":
--  * equipe (Kaique e Ana Clara) e textos institucionais vêm do banco, alterados só pelo responsável;
--  * portfólio da página inicial separado das galerias dos eventos (antes: toda foto pública entrava);
--  * versões responsivas das fotos enviadas pelo Studio (larguras guardadas em media_assets.variants);
--  * agendamento: quantidade de partidas (multiplica preço e duração) e atletas com número da camisa.

alter table public.media_assets
  add column in_portfolio boolean not null default false,
  add column variants integer[] not null default '{}',
  add column focal_x numeric(4,3) not null default 0.5 check (focal_x between 0 and 1),
  add column focal_y numeric(4,3) not null default 0.5 check (focal_y between 0 and 1);
comment on column public.media_assets.variants is 'Larguras das versões geradas no envio (<caminho>-<largura>.jpg), para o srcset.';

-- fotos que já eram públicas e não pertencem a nenhum evento continuam no portfólio
update public.media_assets m set in_portfolio = true
where m.is_public and not exists (select 1 from public.event_media e where e.media_id = m.id);

create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 80),
  role_label text check (length(role_label) <= 80),
  bio text check (length(bio) <= 600),
  photo_media_id uuid references public.media_assets (id) on delete set null,
  instagram text check (instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  sort integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger team_members_touch before update on public.team_members for each row execute function public.touch_updated_at();

-- textos institucionais: só as chaves que o site usa
create table public.site_texts (
  key text primary key check (key in ('hero_title', 'hero_subtitle', 'team_title', 'team_intro', 'closing_title', 'closing_subtitle')),
  value text not null check (length(trim(value)) between 1 and 400),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.staff (id) on delete set null
);
create trigger site_texts_touch before update on public.site_texts for each row execute function public.touch_updated_at();

alter table public.team_members enable row level security;
alter table public.site_texts enable row level security;
revoke all on public.team_members, public.site_texts from anon, authenticated;
grant select on public.team_members, public.site_texts to anon, authenticated;
grant insert, update, delete on public.team_members, public.site_texts to authenticated;

create policy public_read on public.team_members for select to anon, authenticated using (active or public.is_staff());
create policy owner_write on public.team_members for all to authenticated using (public.is_owner()) with check (public.is_owner());
create policy public_read on public.site_texts for select to anon, authenticated using (true);
create policy owner_write on public.site_texts for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- equipe confirmada pelo Danilo; cargo e texto do Kaique vêm do site anterior (v5), escritos por ele em 1ª pessoa
-- fotos da sessão de estúdio da GK (servidas pelo próprio site)
insert into public.media_assets (kind, storage_path, width, height, alt, is_public) values
  ('photo', '/fotos/kaique-lente.jpg', 1706, 2560, 'Kaique, fundador da GK Mídias, segurando uma lente', true),
  ('photo', '/fotos/ana-clara-lente.jpg', 1707, 2560, 'Ana Clara, da equipe GK Mídias, segurando uma lente', true)
on conflict (storage_path) do nothing;
insert into public.team_members (name, role_label, bio, photo_media_id, sort)
select 'Kaique', 'Fundador, fotografia e vídeo',
  'Kaique criou a GK Mídias e trabalha com fotografia esportiva e vídeos de melhores momentos, em jogos de campo e de quadra, com foco em conteúdo que valorize quem está jogando.', (select id from public.media_assets where storage_path = '/fotos/kaique-lente.jpg'), 1
where not exists (select 1 from public.team_members where name = 'Kaique');
insert into public.team_members (name, role_label, bio, photo_media_id, sort)
select 'Ana Clara', 'Equipe GK Mídias',
  'Integrante da equipe GK Mídias, Ana Clara contribui para transformar momentos esportivos em experiências e registros que carregam a identidade da marca.',
  (select id from public.media_assets where storage_path = '/fotos/ana-clara-lente.jpg'), 2
where not exists (select 1 from public.team_members where name = 'Ana Clara');

-- Agendamento: mesma função da 0008 + partidas (1 a 10) e atletas com número da camisa
create or replace function public.create_booking_request(payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  cfg public.settings;
  g jsonb := payload -> 'game';
  c jsonb := payload -> 'contact';
  q jsonb;
  cust_id uuid;
  ord_id uuid;
  ord_code text;
  token text := encode(gen_random_bytes(24), 'hex');
  ev_date date := (payload ->> 'date')::date;
  fmt public.coverage_format := (payload ->> 'format')::public.coverage_format;
  phone text := regexp_replace(coalesce(c ->> 'whatsapp', ''), '\D', '', 'g');
  tq_id uuid := nullif(payload ->> 'travelQuoteId', '')::uuid;
  duration integer;
  l jsonb;
  parent_map jsonb := '{}';
  new_item_id uuid;
  i integer := 0;
  day_status text;
begin
  select * into cfg from public.settings where id;

  -- validações (o cliente valida também, mas o servidor é a autoridade)
  if coalesce((payload ->> 'acceptTerms')::boolean, false) is not true then
    raise exception 'Para enviar, aceite os Termos de serviço, a política de Pagamentos e cancelamento e a Política de privacidade';
  end if;
  if length(trim(coalesce(c ->> 'name', ''))) < 3 then raise exception 'Informe seu nome'; end if;
  if length(phone) not in (10, 11) then raise exception 'Informe o WhatsApp com DDD'; end if;
  if coalesce(g ->> 'sport', '') = '' or coalesce(g ->> 'category', '') = '' then raise exception 'Informe esporte e categoria'; end if;
  if length(trim(coalesce(g ->> 'team', ''))) < 2 then raise exception 'Informe o clube ou time'; end if;
  if length(trim(coalesce(g ->> 'championship', ''))) < 2 then raise exception 'Informe o campeonato'; end if;
  if length(trim(coalesce(g ->> 'venueName', ''))) < 2 then raise exception 'Informe o local'; end if;
  if length(trim(coalesce(g ->> 'address', ''))) < 8 then raise exception 'Informe o endereço completo'; end if;
  if (g ->> 'startTime') !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'Horário inválido'; end if;
  if fmt = 'package' and coalesce((payload ->> 'athletes')::integer, 0) < 1 then raise exception 'Informe a quantidade de atletas do pacote'; end if;

  select a.status into day_status from public.get_availability(ev_date, ev_date) a;
  if day_status = 'full' then raise exception 'Essa data não está disponível'; end if;

  -- anti-abuso simples: no máximo 5 solicitações abertas por WhatsApp
  if (select count(*) from public.orders o join public.customers cu on cu.id = o.customer_id
      where cu.whatsapp = phone and o.status = 'requested') >= 5 then
    raise exception 'Você já tem solicitações em análise. Fale com a GK pelo WhatsApp.';
  end if;

  if tq_id is not null and not exists (select 1 from public.travel_quotes where id = tq_id and expires_at > now()) then
    tq_id := null; -- cotação expirada: deslocamento fica "a calcular" e a equipe recalcula
  end if;

  -- serviço sob orçamento (valor zero) não entra no carrinho: a GK manda o valor pelo WhatsApp
  if exists (select 1 from jsonb_array_elements(payload -> 'cart') x
             join public.catalog_items ci on ci.id = (x ->> 'itemId')::uuid where ci.unit_cents = 0) then
    raise exception 'Este serviço é sob orçamento. Peça o valor à GK pelo WhatsApp.';
  end if;
  q := public.compute_quote(payload -> 'cart', tq_id, 0);

  -- partidas: a quantidade do serviço principal multiplica preço (compute_quote) e duração
  if exists (select 1 from jsonb_array_elements(payload -> 'cart') x
             where coalesce((x ->> 'quantity')::integer, 1) not between 1 and 10) then
    raise exception 'Escolha de 1 a 10 partidas por pedido';
  end if;
  select least(720, coalesce(max(ci.duration_minutes * coalesce((x ->> 'quantity')::integer, 1)), cfg.default_event_minutes)) into duration
  from jsonb_array_elements(payload -> 'cart') x join public.catalog_items ci on ci.id = (x ->> 'itemId')::uuid;

  -- atletas com número da camisa (opcional, até 30)
  if jsonb_typeof(coalesce(payload -> 'roster', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(payload -> 'roster', '[]'::jsonb)) > 30 then
    raise exception 'Lista de atletas inválida (máximo de 30)';
  end if;
  if exists (select 1 from jsonb_array_elements(coalesce(payload -> 'roster', '[]'::jsonb)) a
             where length(trim(coalesce(a ->> 'name', ''))) not between 2 and 80
                or coalesce(a ->> 'jersey', '') !~ '^[0-9A-Za-z]{0,4}$') then
    raise exception 'Confira os atletas: nome com 2 a 80 letras e camisa com até 4 caracteres';
  end if;

  select id into cust_id from public.customers where whatsapp = phone order by created_at limit 1;
  if cust_id is null then
    insert into public.customers (name, whatsapp, email) values (trim(c ->> 'name'), phone, nullif(trim(c ->> 'email'), ''))
    returning id into cust_id;
  end if;

  loop
    ord_code := 'GK-' || public.random_code(6);
    exit when not exists (select 1 from public.orders where code = ord_code);
  end loop;

  insert into public.orders (
    code, access_token_hash, customer_id, format, sport, category, team, opponent, championship, venue_name, address,
    event_date, start_time, duration_minutes, athletes_count, travel_quote_id, travel_status, travel_one_way_km,
    travel_one_way_minutes, items_subtotal_cents, discount_cents, travel_cents, total_cents, deposit_cents, balance_cents,
    customer_notes, terms_version, terms_accepted_at
  ) values (
    ord_code, encode(digest(token, 'sha256'), 'hex'), cust_id, fmt, g ->> 'sport', g ->> 'category', trim(g ->> 'team'),
    nullif(trim(g ->> 'opponent'), ''), trim(g ->> 'championship'), trim(g ->> 'venueName'), trim(g ->> 'address'),
    ev_date, (g ->> 'startTime')::time, duration, nullif(payload ->> 'athletes', '')::integer, tq_id,
    (q ->> 'travelStatus')::public.travel_status, (q ->> 'oneWayKm')::numeric, (q ->> 'oneWayMinutes')::integer,
    (q ->> 'itemsSubtotal')::integer, 0, (q ->> 'travel')::integer, (q ->> 'total')::integer,
    (q ->> 'deposit')::integer, (q ->> 'balance')::integer, nullif(trim(c ->> 'notes'), ''),
    cfg.terms_version, now()
  ) returning id into ord_id;

  for l in select * from jsonb_array_elements(q -> 'lines') loop
    i := i + 1;
    insert into public.order_items (order_id, catalog_item_id, parent_id, name, detail, model, unit_cents, quantity, athletes, hours, amount_cents, sort)
    values (ord_id, (l ->> 'itemId')::uuid, (parent_map ->> (l ->> 'parentItemId'))::uuid, l ->> 'name', l ->> 'detail',
      (l ->> 'model')::public.price_model, (l ->> 'unitCents')::integer, (l ->> 'quantity')::integer,
      nullif(l ->> 'athletes', '')::integer, nullif(l ->> 'hours', '')::numeric, (l ->> 'amount')::integer, i)
    returning id into new_item_id;
    if l ->> 'parentItemId' is null then
      parent_map := parent_map || jsonb_build_object(l ->> 'itemId', new_item_id);
    end if;
  end loop;

  insert into public.order_status_history (order_id, to_status, note) values (ord_id, 'requested', 'Solicitação enviada pelo site');
  insert into public.notifications (order_id, audience, template, payload)
  values (ord_id, 'staff', 'new_request', jsonb_build_object('code', ord_code));

  with novos as (
    insert into public.athletes (name, jersey_number, team, sport, category)
    select trim(a ->> 'name'), nullif(trim(a ->> 'jersey'), ''), trim(g ->> 'team'), trim(g ->> 'sport'), trim(g ->> 'category')
    from jsonb_array_elements(coalesce(payload -> 'roster', '[]'::jsonb)) a
    returning id
  )
  insert into public.order_athletes (order_id, athlete_id) select ord_id, id from novos;

  return jsonb_build_object('code', ord_code, 'token', token, 'quote', q);
end $$;
