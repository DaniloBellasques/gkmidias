-- GK Mídias — regras de negócio no servidor
-- Espelham packages/core (TS). Os testes em supabase/tests conferem os mesmos casos.

-- ---------------------------------------------------------------- utilidades
create or replace function public.gk_tz() returns text language sql immutable as $$ select 'America/Sao_Paulo' $$;

create or replace function public.split_deposit(total integer, out deposit integer, out balance integer)
language plpgsql immutable as $$
begin
  if total is null or total < 0 then raise exception 'total inválido'; end if;
  deposit := round(total::numeric * 3000 / 10000)::integer; -- 30%, meio para cima
  balance := total - deposit;
end $$;

create or replace function public.random_code(len integer) returns text
language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- sem 0/O/1/I
  out text := '';
  b bytea := gen_random_bytes(len);
begin
  for i in 0 .. len - 1 loop
    out := out || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return out;
end $$;

-- ---------------------------------------------------------------- deslocamento
-- Mesma regra de computeTravel (packages/core/src/travel.ts)
create or replace function public.compute_travel(one_way_km numeric, quote_city text default null, quote_state text default null)
returns table (status public.travel_status, billable_km numeric, fee_cents integer, rule text)
language plpgsql stable security definer set search_path = public as $$
declare
  s public.travel_settings;
  ex public.travel_exceptions;
  km numeric;
  travelled numeric;
  billable numeric;
  raw integer;
begin
  select * into s from public.travel_settings where id;
  if one_way_km is null or s.per_km_cents is null then
    return query select 'pending'::public.travel_status, null::numeric, 0, 'pendente'; return;
  end if;
  km := round(one_way_km, 1);

  if quote_city is not null then
    select * into ex from public.travel_exceptions e
      where e.active and lower(e.city) = lower(quote_city) and e.state = upper(quote_state);
    if found then
      return query select 'ok'::public.travel_status, 0::numeric, ex.fixed_fee_cents, 'excecao'; return;
    end if;
  end if;

  if s.max_km is not null and km > s.max_km then
    return query select 'out_of_area'::public.travel_status, null::numeric, 0, 'fora_da_area'; return;
  end if;

  travelled := case when s.round_trip then km * 2 else km end;
  billable := greatest(0, round(travelled - s.free_km, 1));
  if billable = 0 then
    return query select 'ok'::public.travel_status, 0::numeric, 0, 'franquia'; return;
  end if;
  raw := round(billable * s.per_km_cents)::integer;
  if raw < s.min_fee_cents then
    return query select 'ok'::public.travel_status, billable, s.min_fee_cents, 'taxa_minima'; return;
  end if;
  return query select 'ok'::public.travel_status, billable, raw, 'por_km';
end $$;

-- ---------------------------------------------------------------- orçamento
-- Mesma regra de computeQuote (packages/core/src/pricing.ts).
-- cart: [{ "itemId": uuid, "quantity": int, "athletes"?: int, "hours"?: num, "addonIds"?: [uuid] }]
create or replace function public.line_amount(item public.catalog_items, quantity integer, athletes integer, hours numeric)
returns table (amount integer, detail text)
language plpgsql immutable as $$
declare
  a integer;
  d text;
begin
  if quantity is null or quantity < 1 then raise exception 'Quantidade inválida para %', item.name; end if;
  case item.model
    when 'fixed' then
      a := item.unit_cents * quantity;
      d := case when quantity > 1 then quantity || ' × unidade' else 'valor fixo' end;
    when 'per_athlete' then
      if athletes is null or athletes < 1 then raise exception 'Informe a quantidade de atletas para %', item.name; end if;
      a := item.unit_cents * athletes * quantity;
      d := athletes || ' atleta' || case when athletes > 1 then 's' else '' end || case when quantity > 1 then ' × ' || quantity else '' end;
    when 'per_hour' then
      if hours is null or hours <= 0 or (hours * 2) <> trunc(hours * 2) then raise exception 'Horas inválidas para %', item.name; end if;
      a := round(item.unit_cents * hours)::integer * quantity;
      d := replace(trim(trailing '.' from trim(trailing '0' from hours::text)), '.', ',') || ' h' || case when quantity > 1 then ' × ' || quantity else '' end;
  end case;
  if item.min_charge_cents is not null and a < item.min_charge_cents * quantity then
    a := item.min_charge_cents * quantity;
    d := d || ' (valor mínimo)';
  end if;
  return query select a, d;
end $$;

create or replace function public.compute_quote(cart jsonb, travel_quote_id uuid default null, discount_bps integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  line jsonb;
  addon_id text;
  item public.catalog_items;
  addon public.catalog_items;
  la record;
  lines jsonb := '[]';
  subtotal integer := 0;
  discount integer := 0;
  tq public.travel_quotes;
  tr record;
  travel integer := 0;
  total integer;
  sd record;
  qty integer; ath integer; hrs numeric;
begin
  if cart is null or jsonb_typeof(cart) <> 'array' or jsonb_array_length(cart) = 0 then
    raise exception 'O carrinho está vazio';
  end if;
  if jsonb_array_length(cart) > 30 then raise exception 'Carrinho grande demais'; end if;

  for line in select * from jsonb_array_elements(cart) loop
    select * into item from public.catalog_items where id = (line ->> 'itemId')::uuid;
    if not found or not item.active then raise exception 'Item indisponível no catálogo'; end if;
    if item.kind = 'addon' then raise exception '% é um adicional e precisa de um item principal', item.name; end if;
    qty := (line ->> 'quantity')::integer;
    ath := (line ->> 'athletes')::integer;
    hrs := (line ->> 'hours')::numeric;
    select * into la from public.line_amount(item, qty, ath, hrs);
    subtotal := subtotal + la.amount;
    lines := lines || jsonb_build_object('itemId', item.id, 'name', item.name, 'detail', la.detail, 'amount', la.amount,
      'model', item.model, 'unitCents', item.unit_cents, 'quantity', qty, 'athletes', ath, 'hours', hrs);

    for addon_id in select * from jsonb_array_elements_text(coalesce(line -> 'addonIds', '[]')) loop
      select * into addon from public.catalog_items where id = addon_id::uuid;
      if not found or not addon.active or addon.kind <> 'addon' then raise exception 'Adicional indisponível'; end if;
      if not exists (select 1 from public.item_addons where item_addons.item_id = item.id and item_addons.addon_id = addon.id) then
        raise exception 'O adicional % não se aplica a %', addon.name, item.name;
      end if;
      select * into la from public.line_amount(addon, qty, ath, hrs);
      subtotal := subtotal + la.amount;
      lines := lines || jsonb_build_object('itemId', addon.id, 'name', addon.name, 'detail', la.detail, 'amount', la.amount,
        'model', addon.model, 'unitCents', addon.unit_cents, 'quantity', qty, 'athletes', ath, 'hours', hrs, 'parentItemId', item.id);
    end loop;
  end loop;

  if discount_bps < 0 or discount_bps > 10000 then raise exception 'Percentual inválido'; end if;
  discount := round(subtotal::numeric * discount_bps / 10000)::integer;

  if travel_quote_id is not null then
    select * into tq from public.travel_quotes where id = travel_quote_id;
    if not found then raise exception 'Cotação de deslocamento não encontrada'; end if;
    select * into tr from public.compute_travel(tq.one_way_km, tq.city, tq.state);
  else
    select * into tr from public.compute_travel(null);
  end if;
  if tr.status = 'out_of_area' then raise exception 'Endereço fora da área atendida'; end if;
  travel := coalesce(tr.fee_cents, 0);

  total := subtotal - discount + travel;
  select * into sd from public.split_deposit(total);

  return jsonb_build_object(
    'lines', lines,
    'itemsSubtotal', subtotal,
    'discount', discount,
    'travel', travel,
    'travelStatus', tr.status,
    'travelRule', tr.rule,
    'oneWayKm', tq.one_way_km,
    'oneWayMinutes', tq.one_way_minutes,
    'provisional', tr.status = 'pending',
    'total', total,
    'deposit', sd.deposit,
    'balance', sd.balance
  );
end $$;

-- ---------------------------------------------------------------- disponibilidade pública
-- Retorna, por dia: available | check | full. Não expõe detalhes de outros clientes.
create or replace function public.get_availability(from_date date, to_date date)
returns table (day date, status text)
language plpgsql stable security definer set search_path = public as $$
declare
  cfg public.settings;
  capacity integer;
begin
  if to_date < from_date or to_date - from_date > 92 then raise exception 'Intervalo inválido'; end if;
  select * into cfg from public.settings where id;
  select count(*) into capacity from public.staff where active;

  return query
  with days as (
    select d::date as day,
           tstzrange((d::date)::timestamp at time zone gk_tz(), (d::date + 1)::timestamp at time zone gk_tz()) as span
    from generate_series(from_date, to_date, interval '1 day') d
  )
  select days.day,
    case
      when days.day < (now() at time zone gk_tz())::date + coalesce(cfg.min_lead_days, 1) then 'full'
      when capacity = 0 then 'check'
      when exists (select 1 from public.availability_blocks b where b.staff_id is null and b.period @> days.span) then 'full'
      when (select count(*) from public.events e where e.status in ('hold', 'confirmed') and e.period && days.span) >= capacity * 2 then 'full'
      when exists (select 1 from public.events e where e.status in ('hold', 'confirmed') and e.period && days.span)
        or exists (select 1 from public.availability_blocks b where b.period && days.span) then 'check'
      else 'available'
    end
  from days order by days.day;
end $$;

-- ---------------------------------------------------------------- solicitação pública
-- Recebe as 6 etapas, recalcula TUDO no servidor e devolve código + token de acesso.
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

  q := public.compute_quote(payload -> 'cart', tq_id, 0);

  select coalesce(max(ci.duration_minutes), cfg.default_event_minutes) into duration
  from jsonb_array_elements(payload -> 'cart') x join public.catalog_items ci on ci.id = (x ->> 'itemId')::uuid;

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
    customer_notes
  ) values (
    ord_code, encode(digest(token, 'sha256'), 'hex'), cust_id, fmt, g ->> 'sport', g ->> 'category', trim(g ->> 'team'),
    nullif(trim(g ->> 'opponent'), ''), trim(g ->> 'championship'), trim(g ->> 'venueName'), trim(g ->> 'address'),
    ev_date, (g ->> 'startTime')::time, duration, nullif(payload ->> 'athletes', '')::integer, tq_id,
    (q ->> 'travelStatus')::public.travel_status, (q ->> 'oneWayKm')::numeric, (q ->> 'oneWayMinutes')::integer,
    (q ->> 'itemsSubtotal')::integer, 0, (q ->> 'travel')::integer, (q ->> 'total')::integer,
    (q ->> 'deposit')::integer, (q ->> 'balance')::integer, nullif(trim(c ->> 'notes'), '')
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

  return jsonb_build_object('code', ord_code, 'token', token, 'quote', q);
end $$;

-- ---------------------------------------------------------------- pedido do cliente (sem login)
create or replace function public.get_order_for_customer(order_code text, token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders;
begin
  select * into o from public.orders
  where code = upper(order_code) and access_token_hash = encode(digest(token, 'sha256'), 'hex');
  if not found then raise exception 'Pedido não encontrado'; end if;

  return jsonb_build_object(
    'code', o.code, 'status', o.status, 'format', o.format,
    'eventDate', o.event_date, 'startTime', to_char(o.start_time, 'HH24:MI'),
    'sport', o.sport, 'category', o.category, 'team', o.team, 'opponent', o.opponent,
    'championship', o.championship, 'venueName', o.venue_name, 'athletes', o.athletes_count,
    'itemsSubtotal', o.items_subtotal_cents, 'discount', o.discount_cents, 'travel', o.travel_cents,
    'travelStatus', o.travel_status, 'total', o.total_cents, 'deposit', o.deposit_cents, 'balance', o.balance_cents,
    'banlekAlbumUrl', o.banlek_album_url,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'detail', detail, 'amount', amount_cents, 'isAddon', parent_id is not null) order by sort), '[]')
              from public.order_items where order_id = o.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'amount', amount_cents, 'status', status,
                   'pixCopyPaste', case when status = 'pending' then pix_copy_paste end,
                   'pixQrBase64', case when status = 'pending' then pix_qr_base64 end,
                   'checkoutUrl', case when status = 'pending' then checkout_url end,
                   'expiresAt', expires_at, 'confirmedAt', confirmed_at) order by created_at), '[]')
                 from public.payments where order_id = o.id),
    'received', (select coalesce(sum(amount_cents), 0) from public.payments where order_id = o.id and status = 'confirmed'),
    'stage', (select stage from public.deliverables where order_id = o.id),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('label', dl.label, 'url', dl.url) order by dl.created_at), '[]')
              from public.delivery_links dl join public.deliverables d on d.id = dl.deliverable_id
              where d.order_id = o.id and dl.visible_to_customer)
  );
end $$;

-- ---------------------------------------------------------------- autorização de imagem
create or replace function public.sign_consent(payload jsonb, user_agent text default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  g jsonb := payload -> 'guardian';
  term public.consent_terms;
  rec_id uuid;
  proto text;
  a jsonb;
  cpf text := regexp_replace(coalesce(g ->> 'cpf', ''), '\D', '', 'g');
begin
  select * into term from public.consent_terms where id = (payload ->> 'termVersionId')::uuid and active;
  if not found then raise exception 'Versão do termo inválida ou desatualizada'; end if;
  if (payload ->> 'operationalConsent')::boolean is distinct from true then
    raise exception 'É preciso aceitar o termo para registrar e entregar as fotos';
  end if;
  if length(cpf) <> 11 then raise exception 'CPF inválido'; end if;
  if length(trim(coalesce(g ->> 'name', ''))) < 5 then raise exception 'Nome completo do responsável'; end if;
  if jsonb_array_length(coalesce(payload -> 'athletes', '[]')) not between 1 and 10 then raise exception 'Cadastre de 1 a 10 atletas'; end if;

  loop
    proto := to_char(now() at time zone gk_tz(), 'YYYYMMDD') || '-' || public.random_code(6);
    exit when not exists (select 1 from public.consent_records where protocol = proto);
  end loop;

  insert into public.consent_records (protocol, term_id, guardian_name, guardian_cpf, guardian_relationship, guardian_email,
    guardian_whatsapp, operational_consent, marketing_consent, user_agent)
  values (proto, term.id, trim(g ->> 'name'), cpf, (g ->> 'relationship')::public.relationship, lower(trim(g ->> 'email')),
    regexp_replace(coalesce(g ->> 'whatsapp', ''), '\D', '', 'g'), true, coalesce((payload ->> 'marketingConsent')::boolean, false),
    left(user_agent, 300))
  returning id into rec_id;

  for a in select * from jsonb_array_elements(payload -> 'athletes') loop
    if length(trim(coalesce(a ->> 'name', ''))) < 3 then raise exception 'Nome do atleta'; end if;
    insert into public.consent_athletes (consent_id, name, birth_date, team, jersey_number)
    values (rec_id, trim(a ->> 'name'), nullif(a ->> 'birthDate', '')::date, nullif(trim(a ->> 'team'), ''), nullif(trim(a ->> 'jerseyNumber'), ''));
  end loop;

  -- o comprovante devolve só o necessário (CPF mascarado)
  return jsonb_build_object(
    'protocol', proto,
    'signedAt', now(),
    'termVersion', term.version,
    'guardianName', trim(g ->> 'name'),
    'cpfMasked', '***.' || substr(cpf, 4, 3) || '.' || substr(cpf, 7, 3) || '-**',
    'athletes', (select jsonb_agg(name) from public.consent_athletes where consent_id = rec_id),
    'marketingConsent', coalesce((payload ->> 'marketingConsent')::boolean, false)
  );
end $$;

-- ---------------------------------------------------------------- operações da equipe
create or replace function public.require_staff() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare sid uuid := public.current_staff_id();
begin
  if sid is null then raise exception 'Acesso restrito à equipe' using errcode = '42501'; end if;
  return sid;
end $$;

-- Período ocupado = ida + jogo + volta, no fuso de São Paulo
create or replace function public.order_period(o public.orders) returns tstzrange
language sql stable as $$
  select tstzrange(
    ((o.event_date + o.start_time)::timestamp at time zone gk_tz()) - make_interval(mins => coalesce(o.travel_one_way_minutes, 0)),
    ((o.event_date + o.start_time)::timestamp at time zone gk_tz()) + make_interval(mins => o.duration_minutes + coalesce(o.travel_one_way_minutes, 0))
  );
$$;

-- GK confirma a data: cria reserva provisória (hold) que expira com o link do sinal.
create or replace function public.approve_order_date(p_order_id uuid, p_staff_ids uuid[])
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  o public.orders;
  cfg public.settings;
  ev_id uuid;
  p tstzrange;
  s uuid;
begin
  select * into cfg from public.settings where id;
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.status <> 'requested' then raise exception 'Só solicitações novas podem ser aprovadas'; end if;
  if o.travel_status = 'pending' then raise exception 'Calcule o deslocamento antes de aprovar'; end if;
  if coalesce(array_length(p_staff_ids, 1), 0) = 0 then raise exception 'Escolha quem vai cobrir o jogo'; end if;

  p := public.order_period(o);
  if exists (select 1 from public.availability_blocks b where b.staff_id is null and b.period && p) then
    raise exception 'Há um bloqueio geral nesse horário';
  end if;

  -- libera reservas vencidas antes de checar conflitos
  perform public.expire_holds();

  insert into public.events (order_id, title, status, period, hold_expires_at)
  values (o.id, o.team || coalesce(' x ' || o.opponent, '') || ' · ' || o.code, 'hold', p, now() + make_interval(hours => cfg.deposit_link_hours))
  returning id into ev_id;

  foreach s in array p_staff_ids loop
    if exists (select 1 from public.availability_blocks b where b.staff_id = s and b.period && p) then
      raise exception 'Membro da equipe com bloqueio nesse horário';
    end if;
    insert into public.event_staff (event_id, staff_id, period) values (ev_id, s, p); -- exclusion constraint impede conflito
  end loop;

  update public.orders set status = 'awaiting_deposit' where id = o.id;
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (o.id, 'requested', 'awaiting_deposit', sid, 'Data aprovada; aguardando sinal');
  insert into public.notifications (order_id, audience, template, payload)
  values (o.id, 'customer', 'date_approved', jsonb_build_object('code', o.code, 'deposit', o.deposit_cents));
  return ev_id;
exception
  when exclusion_violation then
    raise exception 'Conflito de agenda: alguém da equipe já tem evento nesse horário';
end $$;

create or replace function public.expire_holds() returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  with expired as (
    update public.events set status = 'cancelled'
    where status = 'hold' and hold_expires_at < now()
    returning id, order_id
  ), staff_off as (
    update public.event_staff set active = false where event_id in (select id from expired) returning 1
  ), back as (
    update public.orders set status = 'requested'
    where id in (select order_id from expired) and status = 'awaiting_deposit'
    returning id
  )
  select count(*) into n from back;
  update public.payments set status = 'expired'
  where status = 'pending' and kind = 'deposit' and expires_at < now();
  return n;
end $$;

-- Chamado SOMENTE pela Edge Function do webhook (service_role), após validar a assinatura do provedor.
create or replace function public.confirm_provider_payment(
  p_provider text, p_event_id text, p_provider_payment_id text, p_amount_cents integer, p_payload jsonb
) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  pay public.payments;
  o public.orders;
  received integer;
  ev public.events;
begin
  insert into public.payment_events (provider, provider_event_id, provider_payment_id, payload)
  values (p_provider, p_event_id, p_provider_payment_id, p_payload)
  on conflict (provider, provider_event_id) do nothing;
  if not found then return 'duplicate'; end if;

  select * into pay from public.payments where provider = p_provider and provider_payment_id = p_provider_payment_id for update;
  if not found then
    update public.payment_events set result = 'unknown_payment', processed_at = now() where provider = p_provider and provider_event_id = p_event_id;
    return 'unknown_payment';
  end if;
  if pay.status = 'confirmed' then
    update public.payment_events set result = 'already_confirmed', processed_at = now() where provider = p_provider and provider_event_id = p_event_id;
    return 'already_confirmed';
  end if;
  if p_amount_cents <> pay.amount_cents then
    update public.payment_events set result = 'amount_mismatch', processed_at = now() where provider = p_provider and provider_event_id = p_event_id;
    return 'amount_mismatch';
  end if;

  update public.payments set status = 'confirmed', confirmed_at = now() where id = pay.id;
  select * into o from public.orders where id = pay.order_id for update;

  if pay.kind = 'deposit' and o.status = 'awaiting_deposit' then
    update public.events set status = 'confirmed', hold_expires_at = null where order_id = o.id returning * into ev;
    if ev.id is null then
      raise exception 'Reserva de agenda não encontrada para o pedido %', o.code;
    end if;
    update public.orders set status = 'confirmed' where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note)
    values (o.id, 'awaiting_deposit', 'confirmed', 'Sinal confirmado pelo provedor');
    insert into public.deliverables (order_id, stage) values (o.id, 'event_scheduled') on conflict (order_id) do nothing;
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'customer', 'booking_confirmed', jsonb_build_object('code', o.code)),
           (o.id, 'staff', 'payment_confirmed', jsonb_build_object('code', o.code, 'kind', 'deposit'));
  else
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'staff', 'payment_confirmed', jsonb_build_object('code', o.code, 'kind', pay.kind));
  end if;

  select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
  if received >= o.total_cents and exists (select 1 from public.deliverables where order_id = o.id and stage = 'delivered') then
    update public.orders set status = 'completed' where id = o.id and status = 'confirmed';
  end if;

  update public.payment_events set result = 'confirmed', processed_at = now() where provider = p_provider and provider_event_id = p_event_id;
  return 'confirmed';
end $$;

-- Recalcula o pedido quando a equipe aplica desconto autorizado ou atualiza o deslocamento
create or replace function public.reprice_order(p_order_id uuid, p_discount_bps integer, p_reason text, p_travel_quote_id uuid default null)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  o public.orders;
  cart jsonb;
  q jsonb;
  tq uuid;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.status not in ('requested', 'awaiting_deposit') then raise exception 'Pedido já confirmado não pode ser recalculado'; end if;
  if exists (select 1 from public.payments where order_id = o.id and status = 'pending') then
    raise exception 'Cancele a cobrança pendente antes de recalcular';
  end if;
  if p_discount_bps > 0 and not public.is_owner() then raise exception 'Só o responsável pode autorizar desconto'; end if;

  select jsonb_agg(jsonb_build_object('itemId', p.catalog_item_id, 'quantity', p.quantity, 'athletes', p.athletes, 'hours', p.hours,
           'addonIds', (select coalesce(jsonb_agg(c.catalog_item_id), '[]') from public.order_items c where c.parent_id = p.id)) order by p.sort)
    into cart from public.order_items p where p.order_id = o.id and p.parent_id is null;

  tq := coalesce(p_travel_quote_id, o.travel_quote_id);
  q := public.compute_quote(cart, tq, coalesce(p_discount_bps, 0));

  update public.orders set
    travel_quote_id = tq, travel_status = (q ->> 'travelStatus')::public.travel_status,
    travel_one_way_km = (q ->> 'oneWayKm')::numeric, travel_one_way_minutes = (q ->> 'oneWayMinutes')::integer,
    items_subtotal_cents = (q ->> 'itemsSubtotal')::integer, discount_cents = (q ->> 'discount')::integer,
    discount_reason = p_reason, discount_authorized_by = case when p_discount_bps > 0 then sid end,
    travel_cents = (q ->> 'travel')::integer, total_cents = (q ->> 'total')::integer,
    deposit_cents = (q ->> 'deposit')::integer, balance_cents = (q ->> 'balance')::integer
  where id = o.id;
  return q;
end $$;

create or replace function public.move_production_stage(p_order_id uuid, p_to public.production_stage, p_note text default null)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  d public.deliverables;
  stages public.production_stage[] := enum_range(null::public.production_stage);
  a integer; b integer;
  o public.orders;
  received integer;
begin
  select * into d from public.deliverables where order_id = p_order_id for update;
  if not found then raise exception 'Pedido ainda não confirmado'; end if;
  a := array_position(stages, d.stage); b := array_position(stages, p_to);
  if abs(a - b) <> 1 then raise exception 'A produção avança uma etapa por vez'; end if;

  select * into o from public.orders where id = p_order_id;
  if p_to = 'delivered' then
    select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
    if received < o.total_cents then raise exception 'Saldo pendente: registre o pagamento antes de marcar como entregue'; end if;
  end if;

  update public.deliverables set stage = p_to, notes = coalesce(p_note, notes) where id = d.id;
  insert into public.deliverable_stage_history (deliverable_id, from_stage, to_stage, note, changed_by) values (d.id, d.stage, p_to, p_note, sid);
  if p_to = 'event_done' then update public.events set status = 'done' where order_id = o.id; end if;
  if p_to in ('ready_for_delivery', 'delivered', 'in_editing') then
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'customer', 'production_' || p_to, jsonb_build_object('code', o.code));
  end if;
  if p_to = 'delivered' then
    update public.orders set status = 'completed' where id = o.id and status = 'confirmed';
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, note) values (o.id, 'confirmed', 'completed', sid, 'Material entregue');
  end if;
end $$;

-- Pagamento registrado manualmente (dinheiro, transferência conferida no extrato): exige o responsável
create or replace function public.register_manual_payment(p_order_id uuid, p_kind public.payment_kind, p_amount_cents integer, p_note text)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  pid uuid;
begin
  if not public.is_owner() then raise exception 'Só o responsável registra pagamento manual'; end if;
  if length(coalesce(p_note, '')) < 5 then raise exception 'Descreva o comprovante do pagamento'; end if;
  insert into public.payments (order_id, kind, amount_cents, status, provider, provider_payment_id, manual_note, registered_by, confirmed_at)
  values (p_order_id, p_kind, p_amount_cents, 'pending', 'manual', gen_random_uuid()::text, p_note, sid, null)
  returning id into pid;
  -- passa pelo mesmo caminho do webhook para manter as regras iguais
  perform public.confirm_provider_payment('manual', 'manual-' || pid, (select provider_payment_id from public.payments where id = pid),
    p_amount_cents, jsonb_build_object('note', p_note, 'by', sid));
  return pid;
end $$;

-- Sincroniza o período do evento na equipe escalada
create or replace function public.sync_event_staff_period() returns trigger
language plpgsql as $$
begin
  update public.event_staff set period = new.period, active = new.status in ('hold', 'confirmed') where event_id = new.id;
  return new;
end $$;
create trigger events_sync_staff after update of period, status on public.events for each row execute function public.sync_event_staff_period();
