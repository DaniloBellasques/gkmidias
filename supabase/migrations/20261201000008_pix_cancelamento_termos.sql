-- GK Mídias — Pix direto, cancelamento, aceite dos termos e catálogo inicial (02/12/2026)
-- Só acrescenta. Decisões do Danilo em 02/12/2026:
--  * pagamento como na Tranças da Jhenny: Pix direto na chave da GK (QR estático com valor e código do pedido);
--    a equipe confere o extrato e confirma no GK Admin (register_manual_payment, já existente);
--  * sinal de 30% para garantir a data; saldo de 70% no dia do jogo;
--  * cancelamento pedido pelo cliente até 24 h antes do jogo: sinal devolvido; depois disso, o sinal fica com a GK;
--    cancelamento pela GK: sempre devolve;
--  * agendar exige aceite dos Termos, da política de Pagamentos e cancelamento e da Política de privacidade.
-- O caminho do Mercado Pago (payment-create / payment-webhook) continua no código, sem uso.

alter table public.settings
  add column pix_key text,
  add column pix_receiver_name text,
  add column pix_city text,
  add column cancel_refund_hours integer not null default 24 check (cancel_refund_hours between 0 and 720),
  add column legal_name text,
  add column legal_document text,
  add column terms_version text not null default '2026-12-02';

comment on column public.settings.pix_key is 'Chave Pix da GK. Nunca exposta no site: só vai para quem tem o link do próprio pedido, dentro do código Pix.';
comment on column public.settings.legal_document is 'CNPJ (ou CPF, se o responsável optar por publicar) exibido nas páginas legais.';

alter table public.orders
  add column terms_version text,
  add column terms_accepted_at timestamptz;

update public.settings set whatsapp = coalesce(whatsapp, '11932191997'), instagram = coalesce(instagram, 'gk.midias') where id;

-- Configurações públicas (sem chave Pix)
create or replace function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('businessName', business_name, 'whatsapp', whatsapp, 'instagram', instagram,
                            'email', email, 'banlekUrl', banlek_url, 'minLeadDays', min_lead_days,
                            'cancelRefundHours', cancel_refund_hours, 'legalName', legal_name,
                            'legalDocument', legal_document, 'termsVersion', terms_version,
                            'depositPercent', 30)
  from public.settings where id;
$$;

-- Agendamento: mesma função de antes + aceite obrigatório gravado com a versão dos termos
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

  return jsonb_build_object('code', ord_code, 'token', token, 'quote', q);
end $$;

-- O que o cliente precisa pagar agora, com os dados do Pix da GK (só para quem tem o link do pedido)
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
      'pix', case when cfg.pix_key is null or cfg.pix_receiver_name is null or cfg.pix_city is null then null
                  else jsonb_build_object('key', cfg.pix_key, 'name', cfg.pix_receiver_name, 'city', cfg.pix_city,
                                          'txid', replace(o.code, '-', '')) end)
    end
  );
end $$;

-- Cancelamento registrado pelo responsável, com a regra de devolução aplicada pelo banco
create or replace function public.cancel_order(p_order_id uuid, p_requested_by text, p_reason text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  o public.orders;
  cfg public.settings;
  starts timestamptz;
  in_time boolean;
  refund boolean;
  paid integer;
  note text;
begin
  if not public.is_owner() then raise exception 'Só o responsável cancela pedidos'; end if;
  if p_requested_by not in ('customer', 'gk') then raise exception 'Informe quem pediu o cancelamento'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Descreva o motivo do cancelamento'; end if;
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.status not in ('requested', 'awaiting_deposit', 'confirmed') then raise exception 'Este pedido não pode mais ser cancelado'; end if;
  select * into cfg from public.settings where id;

  starts := lower(public.order_period(o));
  in_time := now() <= starts - make_interval(hours => cfg.cancel_refund_hours);
  refund := p_requested_by = 'gk' or in_time;
  select coalesce(sum(amount_cents), 0) into paid from public.payments where order_id = o.id and status = 'confirmed';

  update public.events set status = 'cancelled', hold_expires_at = null where order_id = o.id and status in ('hold', 'confirmed');
  update public.payments set status = 'expired' where order_id = o.id and status = 'pending';
  if refund and paid > 0 then
    update public.payments set status = 'refunded' where order_id = o.id and status = 'confirmed';
  end if;
  update public.orders set status = 'cancelled' where id = o.id;

  note := case when p_requested_by = 'gk' then 'Cancelado pela GK: ' else 'Cancelado a pedido do cliente: ' end || trim(p_reason);
  if paid > 0 and refund then
    note := note || '. Devolver ' || 'R$ ' || replace(to_char(paid / 100.0, 'FM999999990.00'), '.', ',') || ' por Pix em até 7 dias';
  elsif paid > 0 then
    note := note || '. Pedido feito com menos de ' || cfg.cancel_refund_hours || ' h de antecedência: o sinal fica com a GK';
  end if;
  insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
  values (o.id, o.status, 'cancelled', sid, note);
  insert into public.notifications (order_id, audience, template, payload)
  values (o.id, 'customer', 'order_cancelled', jsonb_build_object('code', o.code, 'refund', refund and paid > 0,
          'amount', case when refund then paid else 0 end));

  return jsonb_build_object('refund', refund and paid > 0, 'refundAmount', case when refund then paid else 0 end,
                            'retained', case when refund then 0 else paid end, 'inTime', in_time);
end $$;

revoke execute on function public.get_order_payment_info(text, text), public.cancel_order(uuid, text, text) from public, anon, authenticated;
grant execute on function public.get_order_payment_info(text, text) to anon, authenticated;
grant execute on function public.cancel_order(uuid, text, text) to authenticated;

-- Catálogo inicial com os valores divulgados no Instagram da GK (os mesmos do GK Studio).
-- unit_cents = 0 marca serviço sob orçamento: aparece no site, mas não entra no carrinho.
insert into public.catalog_items (kind, name, slug, description, category, model, unit_cents, duration_minutes, coverage_format, iphone_option, sort) values
  ('package', 'Vídeo do jogo', 'video-do-jogo', 'Partida gravada no iPhone (futsal). Câmera profissional e futebol de campo são opções abaixo.', 'Vídeos', 'fixed', 6000, 120, 'package', true, 1),
  ('addon', 'Gravação com câmera profissional', 'camera-profissional', 'No lugar do iPhone.', 'Vídeos', 'fixed', 4000, null, null, false, 2),
  ('addon', 'Futebol de campo', 'futebol-de-campo', 'Para jogos de futebol de campo.', 'Vídeos', 'fixed', 5000, null, null, false, 3),
  ('service', 'Melhores momentos', 'melhores-momentos', 'Vídeo dos melhores lances a partir da transmissão já gravada no YouTube.', 'Vídeos', 'fixed', 5500, null, null, true, 4),
  ('service', 'DVD para empresários', 'dvd-empresarios', 'Compilação dos melhores lances do atleta, no formato para empresários.', 'Vídeos', 'fixed', 13000, null, null, true, 5),
  ('service', 'Parceria mensal', 'parceria-mensal', 'Vídeos de melhores momentos e artes durante o mês, mais arte de parceria com a GK.', 'Vídeos', 'fixed', 15000, null, null, true, 6),
  ('service', 'Carrossel do atleta', 'carrossel-do-atleta', 'Sequência de artes para o Instagram do atleta.', 'Artes', 'fixed', 7000, null, null, false, 7),
  ('service', 'Flyer esportivo', 'flyer-esportivo', 'Arte de jogo no padrão das redes.', 'Artes', 'fixed', 3000, null, null, false, 8),
  ('service', 'Flyer com troca de camisa', 'flyer-troca-de-camisa', 'Arte de contratação ou renovação, com troca de camisa.', 'Artes', 'fixed', 4000, null, null, false, 9),
  ('service', 'Fotografia esportiva', 'fotografia-esportiva', 'Fotos de ação tratadas, de campo, quadra e areia.', 'Fotografia', 'fixed', 0, null, null, true, 10),
  ('service', 'Cobertura de campeonato', 'cobertura-de-campeonato', 'Rodadas, finais, premiação e bastidores.', 'Coberturas especiais', 'fixed', 0, null, null, true, 11),
  ('service', 'Vídeo institucional ou promocional', 'video-institucional', 'Roteiro, captação e edição para clube, equipe ou evento.', 'Coberturas especiais', 'fixed', 0, null, null, true, 12),
  ('service', 'Motion graphics', 'motion-graphics', 'Flyers animados, aberturas e vinhetas.', 'Artes', 'fixed', 0, null, null, false, 13)
on conflict (slug) do nothing;

insert into public.item_addons (item_id, addon_id)
select m.id, a.id from public.catalog_items m, public.catalog_items a
where m.slug = 'video-do-jogo' and a.slug in ('camera-profissional', 'futebol-de-campo')
on conflict do nothing;

-- Configurações (incluindo a chave Pix): equipe lê, só o responsável altera
drop policy staff_all on public.settings;
create policy staff_read on public.settings for select to authenticated using (public.is_staff());
create policy owner_write on public.settings for update to authenticated using (public.is_owner()) with check (public.is_owner());

-- Novo link do pedido para a equipe reenviar ao cliente (o anterior deixa de funcionar).
-- O banco guarda só o hash do link; por isso a equipe não consegue recuperar o original.
create or replace function public.reissue_order_link(p_order_id uuid)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  token text := encode(gen_random_bytes(24), 'hex');
begin
  update public.orders set access_token_hash = encode(digest(token, 'sha256'), 'hex') where id = p_order_id;
  if not found then raise exception 'Pedido não encontrado'; end if;
  insert into public.audit_log (table_name, row_id, action, actor)
  values ('orders', p_order_id::text, 'reissue_order_link', sid);
  return token;
end $$;
revoke execute on function public.reissue_order_link(uuid) from public, anon, authenticated;
grant execute on function public.reissue_order_link(uuid) to authenticated;
