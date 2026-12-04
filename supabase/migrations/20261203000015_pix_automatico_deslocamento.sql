-- GK Mídias — Pix automático do sinal (Mercado Pago) e deslocamento configurável (03/12/2026). Só acrescenta.
-- Briefing "Atualização e implementação":
--  * sinal de 30% pago por Pix gerado na hora (Mercado Pago); o horário fica segurado por um prazo e só é
--    confirmado quando o Mercado Pago avisa que o pagamento caiu (webhook). Clique do cliente não confirma nada;
--  * Pix automático fica DESLIGADO até o responsável ligar no Studio (depende das credenciais do Mercado Pago);
--    desligado, tudo funciona como antes (a equipe aprova a data e confirma o Pix pelo extrato);
--  * deslocamento pode ser desligado; ligado, cobra taxa fixa ou por km a partir do CEP de origem.
--    Valores e regras são do responsável: nada é inventado aqui. Pedidos antigos guardam o valor da época.

-- ------------------------------------------------------------------ configurações
alter table public.settings
  add column pix_auto boolean not null default false,
  add column pix_hold_minutes integer not null default 30 check (pix_hold_minutes between 30 and 1440);
comment on column public.settings.pix_auto is 'Pix do sinal gerado na hora pelo Mercado Pago e confirmado pelo webhook. Ligue só depois de cadastrar as credenciais.';
comment on column public.settings.pix_hold_minutes is 'Quanto tempo o horário fica segurado esperando o Pix do sinal (mínimo de 30 min, exigência do Mercado Pago).';

alter table public.travel_settings
  add column enabled boolean not null default false,
  add column method text not null default 'per_km' check (method in ('fixed', 'per_km')),
  add column origin_cep text check (origin_cep is null or origin_cep ~ '^\d{8}$'),
  add column fixed_fee_cents integer check (fixed_fee_cents is null or fixed_fee_cents >= 0);
comment on column public.travel_settings.enabled is 'Desligado: o site não pede CEP para frete, não calcula nem cobra deslocamento.';
comment on column public.travel_settings.method is 'fixed = taxa fixa por jogo; per_km = distância real de carro a partir do CEP de origem (OpenRouteService).';

-- trocar o CEP de origem apaga as coordenadas antigas: a função de rotas localiza o novo CEP na próxima cotação
create or replace function public.travel_origin_changed() returns trigger
language plpgsql as $$
begin
  if new.origin_cep is distinct from old.origin_cep
     and new.base_lat is not distinct from old.base_lat and new.base_lng is not distinct from old.base_lng then
    new.base_lat := null;
    new.base_lng := null;
  end if;
  return new;
end $$;
create trigger travel_settings_origin before update on public.travel_settings for each row execute function public.travel_origin_changed();
revoke execute on function public.travel_origin_changed() from public, anon, authenticated;

-- leitura pela equipe, escrita só pelo responsável e auditoria já valem para travel_settings (0004 e 0012)

alter table public.orders
  add column venue_cep text check (venue_cep is null or venue_cep ~ '^\d{8}$'),
  add column travel_rule text;
comment on column public.orders.travel_rule is 'Regra do deslocamento no momento do pedido: desativado, taxa_fixa, por_km, franquia, taxa_minima, excecao, pendente.';

alter table public.payments add column provider_status text;
-- no máximo uma cobrança pendente por pedido e tipo (dois cliques não geram dois Pix)
create unique index payments_one_pending on public.payments (order_id, kind) where status = 'pending';

-- ------------------------------------------------------------------ deslocamento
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
  if not coalesce(s.enabled, false) then
    return query select 'ok'::public.travel_status, null::numeric, 0, 'desativado'; return;
  end if;

  -- exceção por cidade vale para os dois métodos
  if quote_city is not null then
    select * into ex from public.travel_exceptions e
      where e.active and lower(e.city) = lower(quote_city) and e.state = upper(quote_state);
    if found then
      return query select 'ok'::public.travel_status, 0::numeric, ex.fixed_fee_cents, 'excecao'; return;
    end if;
  end if;

  if s.method = 'fixed' then
    if s.fixed_fee_cents is null then
      return query select 'pending'::public.travel_status, null::numeric, 0, 'pendente'; return;
    end if;
    return query select 'ok'::public.travel_status, null::numeric, s.fixed_fee_cents, 'taxa_fixa'; return;
  end if;

  if one_way_km is null or s.per_km_cents is null then
    return query select 'pending'::public.travel_status, null::numeric, 0, 'pendente'; return;
  end if;
  km := round(one_way_km, 1);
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

create or replace function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('businessName', s.business_name, 'whatsapp', s.whatsapp, 'instagram', s.instagram,
                            'email', s.email, 'banlekUrl', s.banlek_url, 'minLeadDays', s.min_lead_days,
                            'cancelRefundHours', s.cancel_refund_hours, 'legalName', s.legal_name,
                            'legalDocument', s.legal_document, 'termsVersion', s.terms_version,
                            'depositPercent', 30, 'logoPath', s.logo_path, 'tiktok', s.tiktok,
                            'youtubeUrl', s.youtube_url, 'facebookUrl', s.facebook_url,
                            'defaultEventMinutes', s.default_event_minutes,
                            'pixAuto', s.pix_auto, 'pixHoldMinutes', s.pix_hold_minutes,
                            'travelEnabled', coalesce(t.enabled, false), 'travelMethod', t.method)
  from public.settings s left join public.travel_settings t on t.id
  where s.id;
$$;

-- ------------------------------------------------------------------ agenda
-- horário livre? (capacidade = equipe ativa; reservas vencidas não contam; bloqueio geral ocupa tudo)
create or replace function public.slot_available(p_period tstzrange, p_except_order uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.staff where active) > 0
     and not exists (select 1 from public.availability_blocks b where b.staff_id is null and b.period && p_period)
     and (select count(*) from public.events e
          where e.period && p_period
            and (p_except_order is null or e.order_id is distinct from p_except_order)
            and (e.status = 'confirmed' or (e.status = 'hold' and (e.hold_expires_at is null or e.hold_expires_at > now()))))
         < (select count(*) from public.staff where active);
$$;
revoke execute on function public.slot_available(tstzrange, uuid) from public, anon, authenticated;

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
  ), busy as (
    -- reservas vencidas (Pix não pago no prazo) não ocupam a agenda
    select e.period from public.events e
    where e.status = 'confirmed' or (e.status = 'hold' and (e.hold_expires_at is null or e.hold_expires_at > now()))
  )
  select days.day,
    case
      when days.day < (now() at time zone gk_tz())::date + coalesce(cfg.min_lead_days, 1) then 'full'
      when capacity = 0 then 'check'
      when exists (select 1 from public.availability_blocks b where b.staff_id is null and b.period @> days.span) then 'full'
      when (select count(*) from busy where busy.period && days.span) >= capacity * 2 then 'full'
      when exists (select 1 from busy where busy.period && days.span)
        or exists (select 1 from public.availability_blocks b where b.period && days.span) then 'check'
      else 'available'
    end
  from days order by days.day;
end $$;

-- reserva vencida: libera o horário, marca o Pix como vencido e registra no histórico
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
  ), hist as (
    insert into public.order_status_history (order_id, from_status, to_status, note)
    select id, 'awaiting_deposit', 'requested', 'Prazo do sinal venceu sem pagamento; horário liberado' from back
    returning 1
  )
  select count(*) into n from back;
  update public.payments set status = 'expired'
  where status = 'pending' and kind = 'deposit' and expires_at < now();
  return n;
end $$;

-- um pedido tem uma linha de agenda (events.order_id é único): segurar de novo reaproveita a linha
create or replace function public.hold_order_slot(p_order_id uuid, p_status public.event_status, p_until timestamptz)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare o public.orders; ev_id uuid;
begin
  select * into o from public.orders where id = p_order_id;
  insert into public.events (order_id, title, status, period, hold_expires_at)
  values (o.id, o.team || coalesce(' x ' || o.opponent, '') || ' · ' || o.code, p_status, public.order_period(o), p_until)
  on conflict (order_id) do update
    set status = excluded.status, period = excluded.period, hold_expires_at = excluded.hold_expires_at, title = excluded.title
  returning id into ev_id;
  return ev_id;
end $$;
revoke execute on function public.hold_order_slot(uuid, public.event_status, timestamptz) from public, anon, authenticated;

-- ------------------------------------------------------------------ agendamento
-- Mesma função da 0014 + CEP do local quando o deslocamento está ligado, e-mail quando o Pix é automático,
-- reservas vencidas fora da conta do horário lotado e, com Pix automático, horário segurado na hora.
create or replace function public.create_booking_request(payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  cfg public.settings;
  tcfg public.travel_settings;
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
  v_email text := nullif(lower(trim(coalesce(c ->> 'email', ''))), '');
  cep text := nullif(regexp_replace(coalesce(g ->> 'cep', ''), '\D', '', 'g'), '');
  tq_id uuid := nullif(payload ->> 'travelQuoteId', '')::uuid;
  duration integer;
  l jsonb;
  parent_map jsonb := '{}';
  new_item_id uuid;
  i integer := 0;
  day_status text;
  slot tstzrange;
  o public.orders;
  final_status public.order_status := 'requested';
  hold_until timestamptz;
begin
  select * into cfg from public.settings where id;
  select * into tcfg from public.travel_settings where id;

  -- validações (o cliente valida também, mas o servidor é a autoridade)
  if coalesce((payload ->> 'acceptTerms')::boolean, false) is not true then
    raise exception 'Para enviar, aceite os Termos de serviço, a política de Pagamentos e cancelamento e a Política de privacidade';
  end if;
  if length(trim(coalesce(c ->> 'name', ''))) < 3 then raise exception 'Informe seu nome'; end if;
  if length(phone) not in (10, 11) then raise exception 'Informe o WhatsApp com DDD'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'E-mail inválido'; end if;
  if cfg.pix_auto and v_email is null then raise exception 'Informe seu e-mail: ele identifica o pagamento do Pix'; end if;
  if coalesce(g ->> 'sport', '') = '' or coalesce(g ->> 'category', '') = '' then raise exception 'Informe esporte e categoria'; end if;
  if length(trim(coalesce(g ->> 'team', ''))) < 2 then raise exception 'Informe o clube ou time'; end if;
  if length(trim(coalesce(g ->> 'championship', ''))) < 2 then raise exception 'Informe o campeonato'; end if;
  if length(trim(coalesce(g ->> 'venueName', ''))) < 2 then raise exception 'Informe o local'; end if;
  if length(trim(coalesce(g ->> 'address', ''))) < 8 then raise exception 'Informe o endereço completo'; end if;
  if cep is not null and cep !~ '^\d{8}$' then raise exception 'CEP inválido'; end if;
  if coalesce(g ->> 'startTime', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'Horário inválido'; end if;
  if fmt = 'package' and coalesce((payload ->> 'athletes')::integer, 0) < 1 then raise exception 'Informe a quantidade de atletas do pacote'; end if;

  select a.status into day_status from public.get_availability(ev_date, ev_date) a;
  if day_status = 'full' then raise exception 'Essa data não está disponível'; end if;

  -- anti-abuso simples: no máximo 5 solicitações abertas por WhatsApp
  if (select count(*) from public.orders o2 join public.customers cu on cu.id = o2.customer_id
      where cu.whatsapp = phone and o2.status = 'requested') >= 5 then
    raise exception 'Você já tem solicitações em análise. Fale com a GK pelo WhatsApp.';
  end if;

  if coalesce(tcfg.enabled, false) and cep is null then raise exception 'Informe o CEP do local do jogo'; end if;

  if tq_id is not null and not exists (select 1 from public.travel_quotes where id = tq_id and expires_at > now()) then
    tq_id := null; -- cotação expirada: deslocamento fica "a calcular" e a equipe recalcula
  end if;
  if not coalesce(tcfg.enabled, false) or tcfg.method = 'fixed' then
    tq_id := null; -- sem cobrança ou taxa fixa: distância não entra na conta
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

  -- o mesmo jogo não entra duas vezes (clique duplo, voltar e reenviar)
  if exists (select 1 from public.orders o2 join public.customers cu on cu.id = o2.customer_id
             where cu.whatsapp = phone and o2.event_date = ev_date and o2.start_time = (g ->> 'startTime')::time
               and o2.status in ('requested', 'awaiting_deposit', 'confirmed')) then
    raise exception 'Você já enviou uma solicitação para esse jogo. Acompanhe pelo link do pedido ou fale com a GK.';
  end if;

  -- horário lotado: o período da cobertura já ocupa toda a equipe ativa (reservas vencidas não contam)
  slot := tstzrange((ev_date + (g ->> 'startTime')::time)::timestamp at time zone public.gk_tz(),
                    (ev_date + (g ->> 'startTime')::time)::timestamp at time zone public.gk_tz() + make_interval(mins => duration));
  if (select count(*) from public.staff where active) > 0 and not public.slot_available(slot) then
    raise exception 'Esse horário já está reservado. Escolha outro horário ou fale com a GK.';
  end if;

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
    insert into public.customers (name, whatsapp, email) values (trim(c ->> 'name'), phone, v_email)
    returning id into cust_id;
  elsif v_email is not null then
    update public.customers cu set email = v_email where cu.id = cust_id and cu.email is null; -- só completa, nunca troca
  end if;

  loop
    ord_code := 'GK-' || public.random_code(6);
    exit when not exists (select 1 from public.orders where code = ord_code);
  end loop;

  insert into public.orders (
    code, access_token_hash, customer_id, format, sport, category, team, opponent, championship, venue_name, address,
    venue_cep, event_date, start_time, duration_minutes, athletes_count, travel_quote_id, travel_status, travel_rule, travel_one_way_km,
    travel_one_way_minutes, items_subtotal_cents, discount_cents, travel_cents, total_cents, deposit_cents, balance_cents,
    customer_notes, terms_version, terms_accepted_at
  ) values (
    ord_code, encode(digest(token, 'sha256'), 'hex'), cust_id, fmt, g ->> 'sport', g ->> 'category', trim(g ->> 'team'),
    nullif(trim(g ->> 'opponent'), ''), trim(g ->> 'championship'), trim(g ->> 'venueName'), trim(g ->> 'address'),
    cep, ev_date, (g ->> 'startTime')::time, duration, nullif(payload ->> 'athletes', '')::integer, tq_id,
    (q ->> 'travelStatus')::public.travel_status, q ->> 'travelRule', (q ->> 'oneWayKm')::numeric, (q ->> 'oneWayMinutes')::integer,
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

  -- Pix automático: com valor fechado (deslocamento calculado) e horário livre, segura o horário agora.
  -- O pedido só vira "confirmado" quando o Mercado Pago avisa o pagamento (confirm_provider_payment).
  if cfg.pix_auto and q ->> 'travelStatus' = 'ok' then
    select * into o from public.orders where id = ord_id;
    if public.slot_available(public.order_period(o)) then
      hold_until := now() + make_interval(mins => cfg.pix_hold_minutes);
      perform public.hold_order_slot(o.id, 'hold', hold_until);
      update public.orders set status = 'awaiting_deposit' where id = o.id;
      insert into public.order_status_history (order_id, from_status, to_status, note)
      values (o.id, 'requested', 'awaiting_deposit', 'Horário segurado até o Pix do sinal ser pago');
      final_status := 'awaiting_deposit';
    end if;
  end if;

  return jsonb_build_object('code', ord_code, 'token', token, 'quote', q, 'status', final_status, 'holdUntil', hold_until);
end $$;

-- ------------------------------------------------------------------ Pix do sinal (chamado só pela Edge Function payment-pix)
-- Confere o link do pedido, segura (ou segura de novo) o horário e reserva a linha do pagamento ANTES de
-- chamar o Mercado Pago: dois cliques ao mesmo tempo não geram dois Pix (índice payments_one_pending).
create or replace function public.prepare_deposit_pix(order_code text, token text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  cfg public.settings;
  o public.orders;
  cu public.customers;
  p public.payments;
  received integer;
  due integer;
  ev public.events;
  pay_until timestamptz;
  attempt integer;
begin
  select * into cfg from public.settings where id;
  if not cfg.pix_auto then raise exception 'O Pix automático está desligado. A GK envia o Pix pelo WhatsApp.'; end if;

  perform public.expire_holds();
  select * into o from public.orders
  where code = upper(order_code) and access_token_hash = encode(digest(token, 'sha256'), 'hex')
  for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  select * into cu from public.customers where id = o.customer_id;

  if lower(public.order_period(o)) <= now() then raise exception 'O horário desse jogo já passou'; end if;

  -- prazo venceu sem pagamento: segura de novo, se o horário ainda estiver livre
  if o.status = 'requested' then
    if o.travel_status <> 'ok' then raise exception 'A GK ainda está conferindo o deslocamento. O Pix aparece aqui assim que o valor for fechado.'; end if;
    if not public.slot_available(public.order_period(o), o.id) then
      raise exception 'Esse horário foi ocupado enquanto o Pix estava em aberto. Fale com a GK pelo WhatsApp para escolher outro.';
    end if;
    perform public.hold_order_slot(o.id, 'hold', now() + make_interval(mins => cfg.pix_hold_minutes));
    update public.orders set status = 'awaiting_deposit' where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note)
    values (o.id, 'requested', 'awaiting_deposit', 'Cliente gerou novo Pix; horário segurado de novo');
    o.status := 'awaiting_deposit';
  end if;
  if o.status <> 'awaiting_deposit' then raise exception 'Este pedido não tem sinal a pagar.'; end if;

  select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
  due := o.deposit_cents - received;
  if due <= 0 then raise exception 'O sinal deste pedido já foi pago.'; end if;
  if cu.email is null then raise exception 'Informe seu e-mail à GK para gerar o Pix.'; end if;

  select * into ev from public.events where order_id = o.id and status = 'hold' order by created_at desc limit 1 for update;
  if not found then raise exception 'Reserva de agenda não encontrada para o pedido %', o.code; end if;

  select * into p from public.payments where order_id = o.id and kind = 'deposit' and status = 'pending' for update;
  if found then
    if p.provider_payment_id is not null and p.expires_at > now() + interval '1 minute' then
      return jsonb_build_object('reuse', true, 'paymentId', p.id, 'amount', p.amount_cents, 'expiresAt', p.expires_at,
                                'pixCopyPaste', p.pix_copy_paste, 'pixQrBase64', p.pix_qr_base64);
    end if;
    if p.provider_payment_id is null and p.created_at > now() - interval '2 minutes' then
      return jsonb_build_object('busy', true);
    end if;
    update public.payments set status = 'expired' where id = p.id; -- cobrança velha ou que falhou no meio
  end if;

  -- o Mercado Pago exige pelo menos 30 minutos de validade: o horário fica segurado até o Pix vencer
  pay_until := greatest(ev.hold_expires_at, now() + interval '31 minutes');
  update public.events set hold_expires_at = pay_until where id = ev.id;

  select count(*) + 1 into attempt from public.payments where order_id = o.id and kind = 'deposit';
  insert into public.payments (order_id, kind, amount_cents, status, provider, expires_at)
  values (o.id, 'deposit', due, 'pending', 'mercadopago', pay_until)
  returning * into p;

  return jsonb_build_object('reuse', false, 'paymentId', p.id, 'orderId', o.id, 'code', o.code, 'amount', due,
                            'expiresAt', pay_until, 'attempt', attempt, 'email', cu.email, 'name', cu.name);
end $$;
revoke execute on function public.prepare_deposit_pix(text, text) from public, anon, authenticated;
grant execute on function public.prepare_deposit_pix(text, text) to service_role;

-- ------------------------------------------------------------------ confirmação pelo provedor
-- Mesma função da 0003 + pagamento que chega depois do prazo: se o horário ainda estiver livre, confirma;
-- se não estiver (ou o pedido foi cancelado), o pagamento fica registrado e a equipe é avisada para devolver.
create or replace function public.confirm_provider_payment(
  p_provider text, p_event_id text, p_provider_payment_id text, p_amount_cents integer, p_payload jsonb
) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  pay public.payments;
  o public.orders;
  received integer;
  ev public.events;
  v_result text := 'confirmed';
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

  update public.payments set status = 'confirmed', confirmed_at = now(), provider_status = coalesce(p_payload ->> 'status', provider_status)
  where id = pay.id;
  select * into o from public.orders where id = pay.order_id for update;

  if pay.kind = 'deposit' and o.status = 'awaiting_deposit' then
    update public.events set status = 'confirmed', hold_expires_at = null where order_id = o.id and status = 'hold' returning * into ev;
    if ev.id is null then
      raise exception 'Reserva de agenda não encontrada para o pedido %', o.code;
    end if;
    update public.orders set status = 'confirmed' where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note)
    values (o.id, 'awaiting_deposit', 'confirmed', case when p_provider = 'manual' then 'Sinal confirmado pela equipe' else 'Sinal confirmado pelo provedor' end);
    insert into public.deliverables (order_id, stage) values (o.id, 'event_scheduled') on conflict (order_id) do nothing;
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'customer', 'booking_confirmed', jsonb_build_object('code', o.code)),
           (o.id, 'staff', 'payment_confirmed', jsonb_build_object('code', o.code, 'kind', 'deposit'));
  elsif pay.kind = 'deposit' and o.status = 'requested' then
    -- pago depois do prazo: confirma se o horário continua livre
    if public.slot_available(public.order_period(o), o.id) then
      perform public.hold_order_slot(o.id, 'confirmed', null);
      update public.orders set status = 'confirmed' where id = o.id;
      insert into public.order_status_history (order_id, from_status, to_status, note)
      values (o.id, 'requested', 'confirmed', 'Sinal pago depois do prazo; o horário ainda estava livre');
      insert into public.deliverables (order_id, stage) values (o.id, 'event_scheduled') on conflict (order_id) do nothing;
      insert into public.notifications (order_id, audience, template, payload)
      values (o.id, 'customer', 'booking_confirmed', jsonb_build_object('code', o.code)),
             (o.id, 'staff', 'payment_confirmed', jsonb_build_object('code', o.code, 'kind', 'deposit', 'late', true));
    else
      v_result := 'late_conflict';
      insert into public.order_status_history (order_id, from_status, to_status, note)
      values (o.id, o.status, o.status, 'Sinal pago depois do prazo e o horário já foi ocupado: combinar outro horário ou devolver');
      insert into public.notifications (order_id, audience, template, payload)
      values (o.id, 'staff', 'payment_needs_action', jsonb_build_object('code', o.code, 'kind', 'deposit', 'reason', 'horario_ocupado'));
    end if;
  elsif o.status in ('cancelled', 'declined') then
    v_result := 'paid_after_cancel';
    insert into public.order_status_history (order_id, from_status, to_status, note)
    values (o.id, o.status, o.status, 'Pagamento recebido com o pedido já cancelado: devolver ao cliente');
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'staff', 'payment_needs_action', jsonb_build_object('code', o.code, 'kind', pay.kind, 'reason', 'pedido_cancelado'));
  else
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'staff', 'payment_confirmed', jsonb_build_object('code', o.code, 'kind', pay.kind));
  end if;

  select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
  if received >= o.total_cents and exists (select 1 from public.deliverables where order_id = o.id and stage = 'delivered') then
    update public.orders set status = 'completed' where id = o.id and status = 'confirmed';
  end if;

  update public.payment_events set result = v_result, processed_at = now() where provider = p_provider and provider_event_id = p_event_id;
  return v_result;
end $$;

-- ------------------------------------------------------------------ página do pedido
create or replace function public.get_order_for_customer(order_code text, token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders;
  cfg public.settings;
begin
  select * into o from public.orders
  where code = upper(order_code) and access_token_hash = encode(digest(token, 'sha256'), 'hex');
  if not found then raise exception 'Pedido não encontrado'; end if;
  select * into cfg from public.settings where id;

  return jsonb_build_object(
    'code', o.code, 'status', o.status, 'format', o.format,
    'eventDate', o.event_date, 'startTime', to_char(o.start_time, 'HH24:MI'),
    'sport', o.sport, 'category', o.category, 'team', o.team, 'opponent', o.opponent,
    'championship', o.championship, 'venueName', o.venue_name, 'athletes', o.athletes_count,
    'itemsSubtotal', o.items_subtotal_cents, 'discount', o.discount_cents, 'travel', o.travel_cents,
    'travelStatus', o.travel_status, 'travelRule', o.travel_rule,
    'total', o.total_cents, 'deposit', o.deposit_cents, 'balance', o.balance_cents,
    'banlekAlbumUrl', o.banlek_album_url,
    'pixAuto', cfg.pix_auto,
    'holdUntil', (select max(hold_expires_at) from public.events where order_id = o.id and status = 'hold'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'detail', detail, 'amount', amount_cents, 'isAddon', parent_id is not null) order by sort), '[]')
              from public.order_items where order_id = o.id),
    -- código do Pix só enquanto vale e o pedido ainda espera pagamento
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind,
                   'amount', amount_cents,
                   'status', case when status = 'pending' and expires_at < now() then 'expired'::public.payment_status else status end,
                   'pixCopyPaste', case when status = 'pending' and expires_at > now() and o.status in ('awaiting_deposit', 'confirmed') then pix_copy_paste end,
                   'pixQrBase64', case when status = 'pending' and expires_at > now() and o.status in ('awaiting_deposit', 'confirmed') then pix_qr_base64 end,
                   'checkoutUrl', case when status = 'pending' and expires_at > now() and o.status in ('awaiting_deposit', 'confirmed') then checkout_url end,
                   'expiresAt', expires_at, 'confirmedAt', confirmed_at) order by created_at), '[]')
                 from public.payments where order_id = o.id and (provider_payment_id is not null or provider = 'manual')),
    'received', (select coalesce(sum(amount_cents), 0) from public.payments where order_id = o.id and status = 'confirmed'),
    'stage', (select stage from public.deliverables where order_id = o.id),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('label', dl.label, 'url', dl.url) order by dl.created_at), '[]')
              from public.delivery_links dl join public.deliverables d on d.id = dl.deliverable_id
              where d.order_id = o.id and dl.visible_to_customer)
  );
end $$;

-- com o Pix automático ligado, o sinal sai pelo Mercado Pago (sem a chave Pix da GK na página)
create or replace function public.get_order_payment_info(order_code text, token text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  o public.orders;
  cfg public.settings;
  received integer;
  due_kind text;
  due integer;
  deadline timestamptz;
  starts timestamptz;
begin
  select * into o from public.orders
  where code = upper(order_code) and access_token_hash = encode(digest(token, 'sha256'), 'hex');
  if not found then raise exception 'Pedido não encontrado'; end if;
  select * into cfg from public.settings where id;
  select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
  starts := lower(public.order_period(o));

  if o.status = 'awaiting_deposit' then
    due_kind := 'deposit';
    due := o.deposit_cents - received;
    select hold_expires_at into deadline from public.events where order_id = o.id and status = 'hold' order by created_at desc limit 1;
  elsif o.status = 'confirmed' and received < o.total_cents then
    due_kind := 'balance';
    due := o.total_cents - received;
    deadline := starts;
  end if;

  return jsonb_build_object(
    'refundHours', cfg.cancel_refund_hours,
    'refundUntil', starts - make_interval(hours => cfg.cancel_refund_hours),
    'cancellable', o.status in ('requested', 'awaiting_deposit', 'confirmed') and now() < starts,
    'due', case when due_kind is null or due <= 0 then null else jsonb_build_object(
      'kind', due_kind, 'amount', due, 'deadline', deadline,
      'auto', due_kind = 'deposit' and cfg.pix_auto,
      'pix', case when (due_kind = 'deposit' and cfg.pix_auto) or cfg.pix_key is null or cfg.pix_receiver_name is null or cfg.pix_city is null then null
                  else jsonb_build_object('key', cfg.pix_key, 'name', cfg.pix_receiver_name, 'city', cfg.pix_city,
                                          'txid', replace(o.code, '-', '')) end)
    end
  );
end $$;

-- ------------------------------------------------------------------ vencimento automático (a cada 5 minutos)
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    if not exists (select 1 from cron.job where jobname = 'gk-expire-holds') then
      perform cron.schedule('gk-expire-holds', '*/5 * * * *', 'select public.expire_holds()');
    end if;
  end if;
end $$;

-- ------------------------------------------------------------------ aprovar de novo depois de um prazo vencido
-- Mesma função da 0003; a linha de agenda do pedido é reaproveitada (antes, aprovar de novo um pedido cujo
-- prazo venceu batia na regra "um evento por pedido").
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

  ev_id := public.hold_order_slot(o.id, 'hold', now() + make_interval(hours => cfg.deposit_link_hours));

  foreach s in array p_staff_ids loop
    if exists (select 1 from public.availability_blocks b where b.staff_id = s and b.period && p) then
      raise exception 'Membro da equipe com bloqueio nesse horário';
    end if;
    insert into public.event_staff (event_id, staff_id, period) values (ev_id, s, p) -- exclusion constraint impede conflito
      on conflict (event_id, staff_id) do update set active = true, period = excluded.period;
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


-- ------------------------------------------------------------------ pgcrypto no esquema "extensions" (mesma regra da 0011)
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc ~ '(digest|gen_random_bytes)\('
  loop
    execute format('alter function %s set search_path = public, extensions', f);
  end loop;
end $$;
