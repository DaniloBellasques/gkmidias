-- Testes do banco GK Mídias. Cada bloco falha com exceção se a regra quebrar.
-- Os valores abaixo são de TESTE, não preços reais da GK.
\set QUIET on

create or replace function pg_temp.expect_error(sql text, fragment text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'ESPERAVA ERRO (%) mas executou: %', fragment, sql;
exception when others then
  if sqlerrm like 'ESPERAVA ERRO%' then raise; end if;
  if position(lower(fragment) in lower(sqlerrm)) = 0 then
    raise exception 'Erro diferente do esperado. Esperava "%", veio "%"', fragment, sqlerrm;
  end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- dados de teste (como dono do banco)
update public.travel_settings set enabled = true, method = 'per_km', per_km_cents = 150, free_km = 20, min_fee_cents = 3000, round_trip = true, max_km = 150, base_address = 'Base (teste)';
insert into public.travel_exceptions (label, city, state, fixed_fee_cents) values ('Cidade isenta (teste)', 'Cidade Isenta', 'SP', 0);

insert into public.catalog_items (id, kind, name, slug, model, unit_cents, min_charge_cents, duration_minutes, coverage_format) values
  ('11111111-1111-4111-8111-111111111111', 'package', 'Cobertura (teste)', 'cobertura-teste', 'per_athlete', 4000, 20000, 120, 'package'),
  ('22222222-2222-4222-8222-222222222222', 'addon',   'Vídeo (teste)',     'video-teste',     'fixed', 15000, null, null, null),
  ('33333333-3333-4333-8333-333333333333', 'service', 'Arte (teste)',      'arte-teste',      'fixed', 5000, null, null, null),
  ('44444444-4444-4444-8444-444444444444', 'service', 'Hora (teste)',      'hora-teste',      'per_hour', 12000, null, null, null);
insert into public.catalog_items (id, kind, name, slug, model, unit_cents, active) values
  ('55555555-5555-4555-8555-555555555555', 'service', 'Inativo (teste)', 'inativo-teste', 'fixed', 1000, false);
insert into public.item_addons values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');

insert into auth.users values ('aaaaaaaa-0000-4000-8000-000000000001', 'dono@teste'), ('aaaaaaaa-0000-4000-8000-000000000002', 'op@teste'), ('aaaaaaaa-0000-4000-8000-000000000003', 'qualquer@teste');
insert into public.staff (id, user_id, name, role) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Dono (teste)', 'owner'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', 'Operador (teste)', 'operator');

insert into public.travel_quotes (id, address, city, state, lat, lng, one_way_km, one_way_minutes) values
  ('cccccccc-0000-4000-8000-000000000040', 'Endereço 40 km', 'Outra', 'SP', -23.6, -46.5, 40, 45),
  ('cccccccc-0000-4000-8000-000000000012', 'Endereço 12 km', 'Outra', 'SP', -23.6, -46.5, 12, 20),
  ('cccccccc-0000-4000-8000-000000000151', 'Endereço longe', 'Outra', 'SP', -23.6, -46.5, 151, 120),
  ('cccccccc-0000-4000-8000-0000000000e1', 'Endereço isento', 'Cidade Isenta', 'SP', -23.6, -46.5, 40, 45);

-- ---------------------------------------------------------------- 1. sinal 30% / saldo 70%
do $$
declare r record;
begin
  select * into r from public.split_deposit(100000);
  assert r.deposit = 30000 and r.balance = 70000, 'R$1.000 → R$300 + R$700';
  select * into r from public.split_deposit(333);
  assert r.deposit = 100 and r.balance = 233, '333 → 100 + 233 (mesmo resultado do TS)';
  raise notice 'ok 1: sinal 30%% / saldo 70%%';
end $$;

-- ---------------------------------------------------------------- 2. deslocamento (mesmos casos do TS)
do $$
declare r record;
begin
  select * into r from public.compute_travel(8);   assert r.fee_cents = 0 and r.rule = 'franquia', 'franquia';
  select * into r from public.compute_travel(12);  assert r.fee_cents = 3000 and r.rule = 'taxa_minima', 'taxa mínima';
  select * into r from public.compute_travel(40);  assert r.fee_cents = 9000 and r.billable_km = 60, 'por km';
  select * into r from public.compute_travel(151); assert r.status = 'out_of_area', 'fora da área';
  select * into r from public.compute_travel(null); assert r.status = 'pending', 'sem distância → pendente';
  select * into r from public.compute_travel(40, 'cidade isenta', 'sp'); assert r.fee_cents = 0 and r.rule = 'excecao', 'exceção';
  raise notice 'ok 2: deslocamento';
end $$;

-- ---------------------------------------------------------------- 3. orçamento (mesmo caso do TS: total 74.000)
do $$
declare q jsonb;
begin
  q := public.compute_quote('[{"itemId":"11111111-1111-4111-8111-111111111111","quantity":1,"athletes":10,"addonIds":["22222222-2222-4222-8222-222222222222"]},{"itemId":"33333333-3333-4333-8333-333333333333","quantity":2}]', 'cccccccc-0000-4000-8000-000000000040');
  assert (q->>'itemsSubtotal')::int = 65000, 'subtotal ' || (q->>'itemsSubtotal');
  assert (q->>'travel')::int = 9000, 'deslocamento';
  assert (q->>'total')::int = 74000 and (q->>'deposit')::int = 22200 and (q->>'balance')::int = 51800, 'total/sinal/saldo';
  q := public.compute_quote('[{"itemId":"11111111-1111-4111-8111-111111111111","quantity":1,"athletes":2}]', 'cccccccc-0000-4000-8000-000000000040');
  assert (q->'lines'->0->>'amount')::int = 20000, 'valor mínimo';
  q := public.compute_quote('[{"itemId":"44444444-4444-4444-8444-444444444444","quantity":1,"hours":2.5}]', null);
  assert (q->'lines'->0->>'amount')::int = 30000 and (q->>'provisional')::boolean, 'por hora + provisório';
  q := public.compute_quote('[{"itemId":"33333333-3333-4333-8333-333333333333","quantity":2}]', 'cccccccc-0000-4000-8000-000000000040', 1000);
  assert (q->>'discount')::int = 1000 and (q->>'total')::int = 18000, 'desconto só nos itens';
  perform pg_temp.expect_error($q$select public.compute_quote('[{"itemId":"55555555-5555-4555-8555-555555555555","quantity":1}]')$q$, 'indisponível');
  perform pg_temp.expect_error($q$select public.compute_quote('[{"itemId":"22222222-2222-4222-8222-222222222222","quantity":1}]')$q$, 'adicional');
  perform pg_temp.expect_error($q$select public.compute_quote('[{"itemId":"33333333-3333-4333-8333-333333333333","quantity":1,"addonIds":["22222222-2222-4222-8222-222222222222"]}]')$q$, 'não se aplica');
  perform pg_temp.expect_error($q$select public.compute_quote('[{"itemId":"33333333-3333-4333-8333-333333333333","quantity":1}]', 'cccccccc-0000-4000-8000-000000000151')$q$, 'fora da área');
  perform pg_temp.expect_error($q$select public.compute_quote('[]')$q$, 'vazio');
  raise notice 'ok 3: orçamento igual ao motor TS';
end $$;

-- ---------------------------------------------------------------- 4. visitante (anon)
set role anon;
do $$
declare n int; r jsonb; code text; tok text; d date := (now() at time zone 'America/Sao_Paulo')::date + 10;
begin
  perform pg_temp.expect_error('select count(*) from public.orders', 'permission denied');
  perform pg_temp.expect_error('select count(*) from public.customers', 'permission denied');
  perform pg_temp.expect_error('select count(*) from public.payments', 'permission denied');
  perform pg_temp.expect_error('select count(*) from public.consent_records', 'permission denied');
  perform pg_temp.expect_error('select count(*) from public.travel_settings', 'permission denied');
  perform pg_temp.expect_error('select count(*) from public.staff', 'permission denied');
  select count(*) into n from public.catalog_items;
  assert n = 4 + 13, 'anon vê só os itens ativos e públicos (4 do teste + 13 do catálogo inicial), viu ' || n;
  perform pg_temp.expect_error($q$select public.compute_quote('[]', null, 5000)$q$, 'permission denied');
  perform pg_temp.expect_error($q$select public.confirm_provider_payment('x','x','x',1,'{}')$q$, 'permission denied');
  perform pg_temp.expect_error($q$select public.approve_order_date(gen_random_uuid(), '{}')$q$, 'permission denied');

  r := public.create_booking_request(jsonb_build_object(
    'date', d, 'format', 'package', 'athletes', 10, 'travelQuoteId', 'cccccccc-0000-4000-8000-000000000040',
    'game', jsonb_build_object('sport','Futebol','startTime','09:30','category','Sub-13','team','Time A','opponent','Time B','championship','Copa Teste','venueName','Arena Teste','address','Rua de Teste, 100 - Cidade','cep','01001-000'),
    'cart', '[{"itemId":"11111111-1111-4111-8111-111111111111","quantity":1,"athletes":10,"addonIds":["22222222-2222-4222-8222-222222222222"]}]'::jsonb,
    'contact', jsonb_build_object('name','Responsável Teste','whatsapp','(11) 90000-0001','email','r@teste.com'), 'acceptTerms', true));
  code := r->>'code'; tok := r->>'token';
  assert code ~ '^GK-[A-Z2-9]{6}$', 'código do pedido';
  assert (r->'quote'->>'total')::int = 40000 + 15000 + 9000, 'total recalculado no servidor';

  perform pg_temp.expect_error(format('select public.get_order_for_customer(%L, %L)', code, 'token-errado'), 'não encontrado');
  r := public.get_order_for_customer(code, tok);
  assert r->>'status' = 'requested' and (r->>'total')::int = 64000, 'cliente vê o próprio pedido';
  assert not (r ? 'internalNotes') and not (r ? 'customerId'), 'sem campos internos';

  -- dados inválidos são recusados no servidor
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object(
    'date', d, 'format', 'package',
    'game', jsonb_build_object('sport','Futebol','startTime','09:30','category','Sub-13','team','Time A','championship','Copa','venueName','Arena','address','Rua de Teste, 100','cep','01001000'),
    'cart', '[{"itemId":"11111111-1111-4111-8111-111111111111","quantity":1,"athletes":10}]'::jsonb,
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000001'), 'acceptTerms', true)), 'atletas');
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object(
    'date', (now() at time zone 'America/Sao_Paulo')::date, 'format', 'single',
    'game', jsonb_build_object('sport','Futebol','startTime','09:30','category','Sub-13','team','Time A','championship','Copa','venueName','Arena','address','Rua de Teste, 100','cep','01001000'),
    'cart', '[{"itemId":"33333333-3333-4333-8333-333333333333","quantity":1}]'::jsonb,
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000001'), 'acceptTerms', true)), 'não está disponível');
  -- sem aceite dos termos não agenda; serviço sob orçamento não entra no carrinho
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object(
    'date', d, 'format', 'single',
    'game', jsonb_build_object('sport','Futebol','startTime','09:30','category','Sub-13','team','Time A','championship','Copa','venueName','Arena','address','Rua de Teste, 100','cep','01001000'),
    'cart', '[{"itemId":"33333333-3333-4333-8333-333333333333","quantity":1}]'::jsonb,
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000001'))), 'aceite os Termos');
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object(
    'date', d, 'format', 'single',
    'game', jsonb_build_object('sport','Futebol','startTime','09:30','category','Sub-13','team','Time A','championship','Copa','venueName','Arena','address','Rua de Teste, 100','cep','01001000'),
    'cart', jsonb_build_array(jsonb_build_object('itemId', (select id from public.catalog_items where slug = 'fotografia-esportiva'), 'quantity', 1)),
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000001'), 'acceptTerms', true)), 'sob orçamento');
  raise notice 'ok 4: visitante isolado; solicitação recalculada no servidor';
end $$;
reset role;

-- ---------------------------------------------------------------- 5. usuário logado que NÃO é da equipe
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000003';
do $$
declare n int;
begin
  select count(*) into n from public.orders; assert n = 0, 'não-equipe não vê pedidos';
  select count(*) into n from public.customers; assert n = 0, 'não-equipe não vê clientes';
  perform pg_temp.expect_error($q$select public.approve_order_date((select id from public.orders limit 1), array['bbbbbbbb-0000-4000-8000-000000000001'::uuid])$q$, 'restrito');
  raise notice 'ok 5: login sem cadastro na equipe não acessa nada';
end $$;

-- ---------------------------------------------------------------- 6. equipe: aprovação, agenda e conflitos
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare o1 uuid; o2 uuid; ev uuid; n int;
begin
  select count(*) into n from public.orders; assert n = 1, 'operador vê pedidos';
  select id into o1 from public.orders limit 1;
  ev := public.approve_order_date(o1, array['bbbbbbbb-0000-4000-8000-000000000002'::uuid]);
  assert (select status from public.orders where id = o1) = 'awaiting_deposit', 'aguardando sinal';
  assert (select status from public.events where id = ev) = 'hold', 'reserva provisória';
  assert (select upper(period) - lower(period) from public.events where id = ev) = interval '120 minutes' + interval '90 minutes', 'ida + jogo + volta';

  -- segundo pedido no mesmo horário, mesma pessoa → conflito
  insert into public.orders (code, access_token_hash, customer_id, format, sport, category, team, championship, venue_name, address,
    event_date, start_time, duration_minutes, travel_status, items_subtotal_cents, travel_cents, total_cents, deposit_cents, balance_cents)
  select 'GK-TESTE2', 'x', customer_id, 'single', 'Futebol', 'Sub-15', 'Time C', 'Copa', 'Arena', 'Rua', event_date, '10:00', 60, 'ok', 1000, 0, 1000, 300, 700
  from public.orders where id = o1 returning id into o2;
  perform pg_temp.expect_error(format('select public.approve_order_date(%L, array[%L::uuid])', o2, 'bbbbbbbb-0000-4000-8000-000000000002'), 'conflito de agenda');
  -- outra pessoa da equipe pode cobrir
  perform public.approve_order_date(o2, array['bbbbbbbb-0000-4000-8000-000000000001'::uuid]);

  -- operador não altera regra de deslocamento nem dá desconto
  update public.travel_settings set per_km_cents = 1;
  get diagnostics n = row_count; assert n = 0, 'operador não altera deslocamento';
  perform pg_temp.expect_error(format('select public.reprice_order(%L, 1000, %L)', o1, 'teste'), 'responsável');
  raise notice 'ok 6: agenda bloqueia conflito por pessoa; permissões por papel';
exception when assert_failure then raise;
end $$;
reset role;

-- ---------------------------------------------------------------- 7. pagamento via webhook (service_role)
set role service_role;
do $$
declare o public.orders; pid text := 'mp-teste-001'; res text;
begin
  select * into o from public.orders where status = 'awaiting_deposit' and code <> 'GK-TESTE2' limit 1;
  insert into public.payments (order_id, kind, amount_cents, provider, provider_payment_id, expires_at)
  values (o.id, 'deposit', o.deposit_cents, 'mercadopago', pid, now() + interval '1 day');

  res := public.confirm_provider_payment('mercadopago', 'evt-errado', pid, o.deposit_cents - 1, '{}');
  assert res = 'amount_mismatch', 'valor divergente não confirma';
  assert (select status from public.orders where id = o.id) = 'awaiting_deposit', 'ainda aguardando';

  res := public.confirm_provider_payment('mercadopago', 'evt-1', pid, o.deposit_cents, '{}');
  assert res = 'confirmed', 'confirmou: ' || res;
  res := public.confirm_provider_payment('mercadopago', 'evt-1', pid, o.deposit_cents, '{}');
  assert res = 'duplicate', 'webhook repetido é ignorado';
  assert (select status from public.orders where id = o.id) = 'confirmed', 'pedido confirmado';
  assert (select status from public.events where order_id = o.id) = 'confirmed', 'data travada';
  assert (select stage from public.deliverables where order_id = o.id) = 'event_scheduled', 'produção iniciada';
  assert (select count(*) from public.notifications where order_id = o.id and template = 'booking_confirmed') = 1, 'notificação';
  raise notice 'ok 7: só o provedor confirma; idempotente; valor conferido';
end $$;
reset role;

-- ---------------------------------------------------------------- 8. produção e saldo
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare o uuid;
begin
  select id into o from public.orders where status = 'confirmed' limit 1;
  perform pg_temp.expect_error(format('select public.move_production_stage(%L, %L)', o, 'delivered'), 'uma etapa');
  perform public.move_production_stage(o, 'event_done');
  perform public.move_production_stage(o, 'in_production');
  perform public.move_production_stage(o, 'in_editing');
  perform public.move_production_stage(o, 'finished');
  perform public.move_production_stage(o, 'ready_for_delivery');
  perform pg_temp.expect_error(format('select public.move_production_stage(%L, %L)', o, 'delivered'), 'saldo pendente');
  perform pg_temp.expect_error(format('select public.register_manual_payment(%L, %L, 51800, %L)', o, 'balance', 'Pix conferido no extrato'), 'responsável');
  perform pg_temp.expect_error(format('insert into public.payments (order_id, kind, amount_cents, status, provider) values (%L, %L, 1, %L, %L)', o, 'balance', 'confirmed', 'x'), 'permission denied');
  raise notice 'ok 8: produção em etapas; entrega exige saldo quitado; pagamento não é inserido à mão';
end $$;

set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare o public.orders;
begin
  select * into o from public.orders where status = 'confirmed' limit 1;
  perform public.register_manual_payment(o.id, 'balance', o.balance_cents, 'Pix conferido no extrato (teste)');
  perform public.move_production_stage(o.id, 'delivered');
  assert (select status from public.orders where id = o.id) = 'completed', 'concluído';
  raise notice 'ok 9: saldo manual pelo responsável; pedido concluído';
end $$;
reset role;

-- ---------------------------------------------------------------- 10. disponibilidade
do $$
declare s text; d date := (now() at time zone 'America/Sao_Paulo')::date + 20;
begin
  select status into s from public.get_availability(d, d); assert s = 'available', 'livre: ' || s;
  insert into public.availability_blocks (period, reason) values (tstzrange((d::timestamp at time zone 'America/Sao_Paulo'), ((d + 1)::timestamp at time zone 'America/Sao_Paulo')), 'Folga (teste)');
  select status into s from public.get_availability(d, d); assert s = 'full', 'bloqueado: ' || s;
  select status into s from public.get_availability((now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date); assert s = 'full', 'hoje fora do prazo mínimo';
  raise notice 'ok 10: disponibilidade respeita bloqueios e antecedência';
end $$;

-- ---------------------------------------------------------------- 11. autorização de imagem
do $$
begin
  perform pg_temp.expect_error($q$update public.consent_terms set active = true$q$, 'revisão jurídica');
end $$;
update public.consent_terms set legal_reviewed = true, active = true; -- simula termo revisado
set role anon;
do $$
declare r jsonb; term uuid;
begin
  select id into term from public.consent_terms;
  perform pg_temp.expect_error(format($q$select public.sign_consent(%L::jsonb)$q$, jsonb_build_object('termVersionId', term, 'operationalConsent', false, 'marketingConsent', true,
    'guardian', jsonb_build_object('name','Maria da Silva','cpf','529.982.247-25','relationship','mae','email','m@teste.com','whatsapp','11900000000'),
    'athletes', '[{"name":"João Teste"}]'::jsonb)), 'aceitar o termo');
  r := public.sign_consent(jsonb_build_object('termVersionId', term, 'operationalConsent', true, 'marketingConsent', false,
    'guardian', jsonb_build_object('name','Maria da Silva','cpf','529.982.247-25','relationship','mae','email','m@teste.com','whatsapp','11900000000'),
    'athletes', '[{"name":"João Teste"},{"name":"Ana Teste","jerseyNumber":"10"}]'::jsonb), 'teste');
  assert r->>'protocol' ~ '^\d{8}-[A-Z2-9]{6}$', 'protocolo';
  assert r->>'cpfMasked' = '***.982.247-**', 'CPF mascarado no comprovante';
  assert jsonb_array_length(r->'athletes') = 2, 'dois atletas';
  assert (r->>'marketingConsent')::boolean = false, 'divulgação independente';
  perform pg_temp.expect_error('select count(*) from public.consent_records', 'permission denied');
  raise notice 'ok 11: autorização com protocolo; dados protegidos';
end $$;
reset role;

-- ---------------------------------------------------------------- 12. eventos públicos (Etapa 2)
insert into public.media_assets (id, kind, storage_path, alt, is_public) values
  ('dddddddd-0000-4000-8000-000000000001', 'photo', 'teste/publica.jpg', 'Foto pública (teste)', true),
  ('dddddddd-0000-4000-8000-000000000002', 'photo', 'teste/privada.jpg', 'Foto privada (teste)', false);
insert into public.teams (id, slug, name, is_public) values
  ('eeeeeeee-0000-4000-8000-000000000001', 'time-a-teste', 'Time A (teste)', true),
  ('eeeeeeee-0000-4000-8000-000000000002', 'time-oculto-teste', 'Time oculto (teste)', false);
insert into public.championships (id, slug, name, is_public) values ('ffffffff-0000-4000-8000-000000000001', 'copa-teste-2026', 'Copa Teste 2026', true);
insert into public.public_events (id, slug, title, starts_at, championship_id, home_team_id, status, order_id, banlek_album_url) values
  ('abababab-0000-4000-8000-000000000001', 'final-copa-teste', 'Final da Copa Teste', now() - interval '2 days', 'ffffffff-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001', 'published', (select id from public.orders limit 1), 'https://banlek.com/album-teste'),
  ('abababab-0000-4000-8000-000000000002', 'rascunho-teste', 'Evento em rascunho', now() + interval '5 days', null, null, 'draft', null, null);
insert into public.event_media values
  ('abababab-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 1),
  ('abababab-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000002', 2),
  ('abababab-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000001', 1);

do $$
begin
  assert (select published_at is not null from public.public_events where slug = 'final-copa-teste'), 'data de publicação registrada';
  perform pg_temp.expect_error($q$insert into public.teams (slug, name) values ('Slug Inválido', 'x')$q$, 'check');
  perform pg_temp.expect_error($q$insert into public.public_events (slug, title, starts_at, banlek_album_url) values ('x-1', 'x', now(), 'http://inseguro')$q$, 'check');
end $$;

set role anon;
do $$
declare n int;
begin
  select count(*) into n from public.public_events; assert n = 1, 'visitante vê só o evento publicado: ' || n;
  select count(*) into n from public.event_media; assert n = 1, 'galeria pública: só foto pública de evento publicado: ' || n;
  select count(*) into n from public.teams; assert n = 1, 'equipe oculta não aparece';
  select count(*) into n from public.championships; assert n = 1, 'campeonato público';
  perform pg_temp.expect_error('select order_id from public.public_events', 'permission denied');
  perform pg_temp.expect_error($q$insert into public.public_events (slug, title, starts_at) values ('invasor', 'x', now())$q$, 'permission denied');
  perform pg_temp.expect_error($q$update public.public_events set title = 'x'$q$, 'permission denied');
  raise notice 'ok 12: eventos públicos — rascunho, foto privada e pedido interno ficam ocultos';
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare n int;
begin
  select count(*) into n from public.public_events; assert n = 2, 'equipe vê rascunhos';
  insert into public.teams (slug, name) values ('time-b-teste', 'Time B (teste)');
  update public.public_events set status = 'published' where slug = 'rascunho-teste';
  raise notice 'ok 13: equipe cadastra e publica eventos';
end $$;
reset role;

-- ---------------------------------------------------------------- 14. envio de fotos (Etapa 6)
do $$ begin
  assert (select public and 'image/jpeg' = any (allowed_mime_types) from storage.buckets where id = 'media'), 'bucket media público, só imagens';
end $$;

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare ev uuid; m uuid;
begin
  insert into storage.objects (bucket_id, name) values ('media', 'eventos/teste/foto-1.jpg');
  insert into public.media_assets (kind, storage_path, alt, width, height, is_public, event_label)
    values ('photo', 'eventos/teste/foto-1.jpg', 'Foto do jogo', 2400, 1600, true, 'Teste') returning id into m;
  select id into ev from public.public_events where slug = 'final-copa-teste';
  insert into public.event_media (event_id, media_id, sort) values (ev, m, 3);
  update public.public_events set cover_media_id = m where id = ev;
  raise notice 'ok 14a: equipe envia foto, monta galeria e escolhe capa';
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000003';
do $$
declare n int;
begin
  perform pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('media', 'invasor.jpg')$q$, 'row-level security');
  perform pg_temp.expect_error($q$insert into public.media_assets (kind, storage_path) values ('photo', 'x.jpg')$q$, 'row-level security');
  select count(*) into n from storage.objects; assert n = 0, 'usuário fora da equipe não lista arquivos';
  raise notice 'ok 14b: usuário logado fora da equipe não envia nem lista arquivos';
end $$;
reset role;

set role anon;
do $$ begin
  perform pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('media', 'anonimo.jpg')$q$, 'row-level security');
  raise notice 'ok 14c: visitante não envia arquivos';
end $$;
reset role;

-- daqui em diante o deslocamento fica desligado (padrão da 0015): os pedidos não precisam de CEP
update public.travel_settings set enabled = false;

-- ---------------------------------------------------------------- 15. Pix direto e cancelamento (02/12/2026)
do $$
declare r jsonb;
begin
  r := public.get_public_settings();
  assert (r->>'cancelRefundHours')::int = 24 and not (r ? 'pixKey') and r::text !~* '(pix_?key|receiver|\+55)', 'configurações públicas sem chave Pix';
  assert r->>'whatsapp' = '11932191997' and r->>'instagram' = 'gk.midias', 'contato inicial';
  assert (select count(*) from public.catalog_items where slug in ('video-do-jogo','melhores-momentos','dvd-empresarios')) = 3, 'catálogo inicial';
  assert (select terms_version is not null and terms_accepted_at is not null from public.orders where code like 'GK-%' and code <> 'GK-TESTE2' order by created_at limit 1), 'aceite gravado no pedido';
  raise notice 'ok 15a: catálogo inicial, contato e aceite dos termos gravado';
end $$;

-- pedido novo, 30 dias à frente, aprovado
set role anon;
create temp table t15 (code text, tok text);
grant all on t15 to anon, authenticated;
do $$
declare r jsonb;
begin
  r := public.create_booking_request(jsonb_build_object(
    'date', (now() at time zone 'America/Sao_Paulo')::date + 30, 'format', 'package', 'athletes', 1,
    'game', jsonb_build_object('sport','Futsal','startTime','15:00','category','Sub-11','team','Time Pix','championship','Copa Pix','venueName','Ginásio','address','Rua do Pix, 10 - Cidade'),
    'cart', jsonb_build_array(jsonb_build_object('itemId', (select id from public.catalog_items where slug = 'video-do-jogo'), 'quantity', 1, 'athletes', 1,
              'addonIds', jsonb_build_array((select id from public.catalog_items where slug = 'camera-profissional')))),
    'contact', jsonb_build_object('name','Cliente Pix','whatsapp','11900000099'), 'acceptTerms', true));
  insert into t15 values (r->>'code', r->>'token');
  assert (r->'quote'->>'itemsSubtotal')::int = 10000, 'vídeo do jogo futsal com câmera = R$ 100';
  r := public.get_order_payment_info(r->>'code', r->>'token');
  assert r->'due' = 'null'::jsonb and (r->>'cancellable')::boolean, 'nada a pagar antes da aprovação';
end $$;
reset role;
update public.orders set travel_status = 'ok' where code = (select code from t15);

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$ begin
  perform public.approve_order_date((select id from public.orders where code = (select code from t15)), array['bbbbbbbb-0000-4000-8000-000000000001'::uuid]);
  perform pg_temp.expect_error(format('select public.cancel_order(%L, %L, %L)', (select id from public.orders where code = (select code from t15)), 'customer', 'cliente desistiu'), 'responsável');
end $$;
reset role;

set role anon;
do $$
declare r jsonb; c text := (select code from t15); t text := (select tok from t15);
begin
  r := public.get_order_payment_info(c, t);
  assert r->'due'->>'kind' = 'deposit' and (r->'due'->>'amount')::int = 3000 and r->'due'->'pix' = 'null'::jsonb, 'sinal de 30% sem Pix configurado: ' || r::text;
  perform pg_temp.expect_error(format('select public.get_order_payment_info(%L, %L)', c, 'errado'), 'não encontrado');
end $$;
reset role;

update public.settings set pix_key_type = 'phone', pix_key = '+5511999999999', pix_receiver_name = 'GK MIDIAS', pix_city = 'SAO PAULO';
set role anon;
do $$
declare r jsonb := public.get_order_payment_info((select code from t15), (select tok from t15));
begin
  assert r->'due'->'pix'->>'key' = '+5511999999999' and r->'due'->'pix'->>'txid' = replace((select code from t15), '-', ''), 'Pix só para quem tem o link';
  assert r->'due'->>'deadline' is not null, 'prazo da reserva';
  raise notice 'ok 15b: sinal com Pix direto; dados do Pix só com o link do pedido';
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare o uuid := (select id from public.orders where code = (select code from t15)); r jsonb;
begin
  perform public.register_manual_payment(o, 'deposit', 3000, 'Pix conferido no extrato (teste 15)');
  assert (select status from public.orders where id = o) = 'confirmed', 'sinal confirmado à mão';
  perform pg_temp.expect_error(format('select public.cancel_order(%L, %L, %L)', o, 'cliente', 'motivo qualquer'), 'quem pediu');
  perform pg_temp.expect_error(format('select public.cancel_order(%L, %L, %L)', o, 'customer', 'x'), 'motivo');
  r := public.cancel_order(o, 'customer', 'Cliente desistiu do jogo');
  assert (r->>'refund')::boolean and (r->>'refundAmount')::int = 3000, 'cancelado com antecedência: sinal devolvido';
  assert (select status from public.orders where id = o) = 'cancelled' and (select status from public.events where order_id = o) = 'cancelled', 'pedido e agenda liberados';
  assert (select status from public.payments where order_id = o) = 'refunded', 'pagamento marcado para devolução';
  assert (select note from public.order_status_history where order_id = o order by id desc limit 1) like '%Devolver R$ 30,00%', 'histórico';
  perform pg_temp.expect_error(format('select public.cancel_order(%L, %L, %L)', o, 'customer', 'de novo'), 'não pode mais');
  raise notice 'ok 15c: cancelamento com antecedência devolve o sinal; só o responsável cancela';
end $$;
reset role;

-- jogo daqui a 3 horas, sinal pago: cliente cancela fora do prazo; GK cancela outro e devolve
do $$
declare o1 uuid; o2 uuid; r jsonb; cust uuid := (select id from public.customers limit 1);
  st time := ((now() at time zone 'America/Sao_Paulo') + interval '3 hours')::time;
  dt date := ((now() at time zone 'America/Sao_Paulo') + interval '3 hours')::date;
begin
  insert into public.orders (code, access_token_hash, customer_id, status, format, sport, category, team, championship, venue_name, address,
    event_date, start_time, duration_minutes, travel_status, items_subtotal_cents, travel_cents, total_cents, deposit_cents, balance_cents)
  values ('GK-PRAZO1', 'x', cust, 'confirmed', 'package', 'Futsal', 'Sub-9', 'Time T', 'Copa', 'Arena', 'Rua', dt, st, 60, 'ok', 10000, 0, 10000, 3000, 7000),
         ('GK-PRAZO2', 'y', cust, 'confirmed', 'package', 'Futsal', 'Sub-9', 'Time U', 'Copa', 'Arena', 'Rua', dt, st, 60, 'ok', 10000, 0, 10000, 3000, 7000);
  select id into o1 from public.orders where code = 'GK-PRAZO1';
  select id into o2 from public.orders where code = 'GK-PRAZO2';
  insert into public.payments (order_id, kind, amount_cents, status, provider, confirmed_at)
  values (o1, 'deposit', 3000, 'confirmed', 'manual', now()), (o2, 'deposit', 3000, 'confirmed', 'manual', now());
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
  set local role authenticated;
  r := public.cancel_order(o1, 'customer', 'Cliente desistiu em cima da hora');
  assert not (r->>'refund')::boolean and (r->>'retained')::int = 3000, 'fora do prazo: sinal fica com a GK';
  assert (select status from public.payments where order_id = o1) = 'confirmed', 'pagamento mantido';
  r := public.cancel_order(o2, 'gk', 'Chuva forte, jogo adiado pela GK');
  assert (r->>'refund')::boolean, 'cancelamento pela GK sempre devolve';
  raise notice 'ok 15d: fora do prazo o sinal fica; cancelamento pela GK devolve';
end $$;
reset role;

-- ---------------------------------------------------------------- 16. configurações e novo link do pedido
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare n int; novo text; o public.orders;
begin
  update public.settings set pix_key = 'chave-do-operador';
  get diagnostics n = row_count; assert n = 0, 'operador não troca a chave Pix';
  assert (select pix_key from public.settings) = '+5511999999999', 'chave intacta';
  select * into o from public.orders where code = (select code from t15);
  novo := public.reissue_order_link(o.id);
  assert length(novo) = 48, 'novo link';
  perform public.get_order_for_customer(o.code, novo);
  perform pg_temp.expect_error(format('select public.get_order_for_customer(%L, %L)', o.code, (select tok from t15)), 'não encontrado');
  raise notice 'ok 16a: só o responsável altera configurações; novo link substitui o antigo';
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare n int;
begin
  update public.settings set cancel_refund_hours = 48;
  get diagnostics n = row_count; assert n = 1, 'responsável altera';
  update public.settings set cancel_refund_hours = 24;
end $$;
reset role;
set role anon;
do $$ begin
  perform pg_temp.expect_error($q$select public.reissue_order_link(gen_random_uuid())$q$, 'permission denied');
  perform pg_temp.expect_error($q$select public.cancel_order(gen_random_uuid(), 'gk', 'teste de permissão')$q$, 'permission denied');
  raise notice 'ok 16b: visitante não gera link nem cancela';
end $$;
reset role;

-- ---------------------------------------------------------------- 17. partidas, atletas com camisa e conteúdo do site
set role anon;
do $$
declare r jsonb; o public.orders; d date := (now() at time zone 'America/Sao_Paulo')::date + 40;
  game jsonb := jsonb_build_object('sport','Futsal','startTime','09:00','category','Sub-13','team','Time Camisa','championship','Copa','venueName','Ginásio','address','Rua das Partidas, 5 - Cidade');
  vid uuid := (select id from public.catalog_items where slug = 'video-do-jogo');
  cam uuid := (select id from public.catalog_items where slug = 'camera-profissional');
begin
  r := public.create_booking_request(jsonb_build_object('date', d, 'format', 'package', 'athletes', 2, 'game', game,
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 3, 'athletes', 2, 'addonIds', jsonb_build_array(cam))),
    'roster', '[{"name":"João Atleta","jersey":"10"},{"name":"Pedro Atleta","jersey":"7"}]'::jsonb,
    'contact', jsonb_build_object('name','Resp Partidas','whatsapp','11900000077'), 'acceptTerms', true));
  assert (r->'quote'->>'itemsSubtotal')::int = 30000, '3 partidas com câmera = 3 × R$ 100: ' || (r->'quote'->>'itemsSubtotal');
  reset role;
  select * into o from public.orders where code = r->>'code';
  assert o.duration_minutes = 360, '3 partidas de 2 h = 6 h na agenda';
  assert (select count(*) from public.order_athletes oa join public.athletes a on a.id = oa.athlete_id where oa.order_id = o.id and a.jersey_number in ('10','7')) = 2, 'atletas com camisa ligados ao pedido';
  set local role anon;
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object('date', d + 1, 'format', 'package', 'athletes', 1, 'game', game,
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 11, 'athletes', 1)),
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000078'), 'acceptTerms', true)), '1 a 10 partidas');
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object('date', d + 1, 'format', 'package', 'athletes', 1, 'game', game,
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 1, 'athletes', 1)),
    'roster', '[{"name":"<script>","jersey":"10; drop"}]'::jsonb,
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000078'), 'acceptTerms', true)), 'Confira os atletas');
  raise notice 'ok 17a: partidas multiplicam preço e duração; atletas e camisas validados e ligados ao pedido';
end $$;
reset role;

set role anon;
do $$
declare n int;
begin
  select count(*) into n from public.team_members; assert n = 2, 'visitante vê a equipe ativa';
  assert (select count(*) from public.media_assets where storage_path = '/fotos/ana-clara-lente.jpg') = 1, 'foto da Ana Clara pública';
  perform pg_temp.expect_error($q$insert into public.site_texts (key, value) values ('hero_title', 'invasão')$q$, 'permission denied');
  raise notice 'ok 17b: equipe e textos visíveis ao público, sem escrita';
end $$;
reset role;

set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare n int;
begin
  perform pg_temp.expect_error($q$insert into public.site_texts (key, value) values ('hero_title', 'texto do operador')$q$, 'row-level security');
  update public.team_members set role_label = 'Chefe' where name = 'Ana Clara';
  get diagnostics n = row_count; assert n = 0, 'operador não altera a equipe';
  raise notice 'ok 17c: operador não altera equipe nem textos';
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$ begin
  insert into public.site_texts (key, value) values ('hero_title', 'Mais que fotografias.');
  perform pg_temp.expect_error($q$insert into public.site_texts (key, value) values ('chave_livre', 'x')$q$, 'check');
  update public.team_members set bio = 'Fundador.' where name = 'Kaique';
  assert (select bio from public.team_members where name = 'Kaique') = 'Fundador.', 'responsável altera a equipe';
  raise notice 'ok 17d: responsável altera equipe e textos; só chaves conhecidas';
end $$;
reset role;

-- ---------------------------------------------------------------- 18. limites de tentativas e pagamento sem duplicidade
set request.jwt.claim.sub = '';
set session authorization authenticator;
set role anon;
select set_config('request.headers', '{"x-forwarded-for": "203.0.113.9, 10.0.0.1"}', false);
do $$
declare i int; d date := (now() at time zone 'America/Sao_Paulo')::date + 50; r jsonb;
begin
  for i in 1..6 loop
    r := public.create_booking_request(jsonb_build_object('date', d + i, 'format', 'package', 'athletes', 1,
      'game', jsonb_build_object('sport','Futsal','startTime','10:00','category','Sub-9','team','Robô ' || i,'championship','Copa','venueName','Ginásio','address','Rua do Teste, 1 - Cidade'),
      'cart', jsonb_build_array(jsonb_build_object('itemId', (select id from public.catalog_items where slug = 'video-do-jogo'), 'quantity', 1, 'athletes', 1)),
      'contact', jsonb_build_object('name','Robô','whatsapp','1190000' || lpad(i::text, 4, '0')), 'acceptTerms', true));
  end loop;
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object('date', d + 9, 'format', 'package', 'athletes', 1,
      'game', jsonb_build_object('sport','Futsal','startTime','10:00','category','Sub-9','team','Robô 7','championship','Copa','venueName','Ginásio','address','Rua do Teste, 1 - Cidade'),
      'cart', jsonb_build_array(jsonb_build_object('itemId', (select id from public.catalog_items where slug = 'video-do-jogo'), 'quantity', 1, 'athletes', 1)),
      'contact', jsonb_build_object('name','Robô','whatsapp','11900009999'), 'acceptTerms', true)), 'Muitas tentativas');
  perform pg_temp.expect_error($q$select public.hit_rate_limit('x', 'y', 1, 60)$q$, 'permission denied');
  perform pg_temp.expect_error($q$select * from public.rate_limit_hits$q$, 'permission denied');
  raise notice 'ok 18a: 7º pedido do mesmo IP na hora é recusado; contadores fora do alcance da API';
end $$;
reset role;
reset session authorization;
select set_config('request.headers', '{"x-forwarded-for": "198.51.100.7"}', false);
set session authorization authenticator;
set role anon;
do $$ begin
  perform public.create_booking_request(jsonb_build_object('date', (now() at time zone 'America/Sao_Paulo')::date + 60, 'format', 'package', 'athletes', 1,
    'game', jsonb_build_object('sport','Futsal','startTime','10:00','category','Sub-9','team','Outro IP','championship','Copa','venueName','Ginásio','address','Rua do Teste, 1 - Cidade'),
    'cart', jsonb_build_array(jsonb_build_object('itemId', (select id from public.catalog_items where slug = 'video-do-jogo'), 'quantity', 1, 'athletes', 1)),
    'contact', jsonb_build_object('name','Cliente','whatsapp','11977776666'), 'acceptTerms', true));
  raise notice 'ok 18b: outro IP continua agendando; o IP fica só como hash';
end $$;
reset role;
reset session authorization;
do $$ begin
  assert not exists (select 1 from public.rate_limit_hits where key_hash like '%203.0.113%'), 'IP não fica em texto';
end $$;

-- pagamento manual: sem sinal duplicado, sem valor acima do total
do $$
declare o uuid; cust uuid := (select id from public.customers limit 1);
begin
  insert into public.orders (code, access_token_hash, customer_id, status, format, sport, category, team, championship, venue_name, address,
    event_date, start_time, duration_minutes, travel_status, items_subtotal_cents, travel_cents, total_cents, deposit_cents, balance_cents)
  values ('GK-DUPL01', 'z', cust, 'confirmed', 'package', 'Futsal', 'Sub-9', 'Time D', 'Copa', 'Arena', 'Rua',
    (now() at time zone 'America/Sao_Paulo')::date + 70, '10:00', 60, 'ok', 10000, 0, 10000, 3000, 7000) returning id into o;
  insert into public.payments (order_id, kind, amount_cents, status, provider, confirmed_at) values (o, 'deposit', 3000, 'confirmed', 'manual', now());
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
  set local role authenticated;
  perform pg_temp.expect_error(format('select public.register_manual_payment(%L, %L, 3000, %L)', o, 'deposit', 'clique duplo'), 'já foi confirmado');
  perform pg_temp.expect_error(format('select public.register_manual_payment(%L, %L, 8000, %L)', o, 'balance', 'valor a mais'), 'passa do que falta');
  perform pg_temp.expect_error(format('select public.register_manual_payment(%L, %L, 0, %L)', o, 'balance', 'valor zerado'), 'Valor inválido');
  perform public.register_manual_payment(o, 'balance', 7000, 'Saldo no dia do jogo');
  assert (select sum(amount_cents) from public.payments where order_id = o and status = 'confirmed') = 10000, 'total pago = total do pedido';
  raise notice 'ok 18c: sem sinal duplicado e sem pagamento acima do total';
end $$;
reset role;

-- 19. fotos atuais do site já estão no banco: a primeira foto do Studio não apaga as outras
do $$
begin
  set local role anon;
  assert (select count(*) from public.media_assets where in_portfolio and storage_path like '/fotos/%') = 14, 'portfólio atual no banco';
  assert exists (select 1 from public.media_assets where storage_path = '/fotos/jogo-goleiro.jpg' and in_portfolio), 'foto do portfólio visível ao público';
  assert (select count(*) from public.hero_slides h join public.media_assets m on m.id = h.media_id where m.storage_path like '/fotos/%') = 3, 'abertura atual no banco';
  raise notice 'ok 19: fotos atuais do site no banco, visíveis e editáveis pelo Studio';
end $$;
reset role;

-- 20. Gerenciar Site, fotos privadas, preços e horário (migração 0014)
set role anon;
do $$
declare s jsonb := public.get_public_settings(); r jsonb; d date := (now() at time zone 'America/Sao_Paulo')::date + 50;
  game jsonb := jsonb_build_object('sport','Futsal','startTime','19:30','category','Sub-15','team','Time Horário','championship','Copa','venueName','Ginásio','address','Rua do Horário, 10 - Cidade');
  vid uuid := (select id from public.catalog_items where slug = 'video-do-jogo');
begin
  assert s ? 'logoPath' and s ? 'tiktok' and not s ? 'pixKey', 'configurações públicas com logo e redes, sem Pix';
  assert (select count(*) from public.team_members where photo2_media_id is not null) = 2, 'equipe com duas fotos por pessoa';
  r := public.create_booking_request(jsonb_build_object('date', d, 'format', 'package', 'athletes', 1, 'game', game,
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 1, 'athletes', 1)),
    'contact', jsonb_build_object('name','Resp Horário','whatsapp','11900000090'), 'acceptTerms', true));
  -- o mesmo jogo de novo (clique duplo)
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object('date', d, 'format', 'package', 'athletes', 1, 'game', game,
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 1, 'athletes', 1)),
    'contact', jsonb_build_object('name','Resp Horário','whatsapp','11900000090'), 'acceptTerms', true)), 'já enviou uma solicitação');
  -- horário fora do formato
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object('date', d, 'format', 'package', 'athletes', 1,
    'game', game || '{"startTime":"24:00"}', 'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 1, 'athletes', 1)),
    'contact', jsonb_build_object('name','Resp','whatsapp','11900000091'), 'acceptTerms', true)), 'Horário inválido');
  reset role;
  assert (select to_char(start_time, 'HH24:MI') from public.orders where code = r->>'code') = '19:30', 'horário gravado como escolhido';
  -- período reservado: 19:30 no fuso de São Paulo = 22:30 UTC
  assert (select (event_date + start_time)::timestamp at time zone 'America/Sao_Paulo' from public.orders where code = r->>'code')
         = ((d::text || ' 22:30:00+00')::timestamptz), 'horário no fuso de São Paulo';
  raise notice 'ok 20a: horário gravado no fuso certo; pedido duplicado e horário inválido recusados';
end $$;
reset role;

-- horário lotado: toda a equipe ativa já está no período
do $$
declare o public.orders; d date := (now() at time zone 'America/Sao_Paulo')::date + 55;
  game jsonb := jsonb_build_object('sport','Futsal','startTime','20:00','category','Sub-15','team','Time Lotado','championship','Copa','venueName','Ginásio','address','Rua Lotada, 10 - Cidade');
  vid uuid := (select id from public.catalog_items where slug = 'video-do-jogo');
  p tstzrange := tstzrange((d + time '19:00')::timestamp at time zone 'America/Sao_Paulo', (d + time '23:00')::timestamp at time zone 'America/Sao_Paulo');
begin
  insert into public.events (title, status, period) values ('Ocupado 1', 'confirmed', p), ('Ocupado 2', 'confirmed', p);
  set local role anon;
  perform pg_temp.expect_error(format($q$select public.create_booking_request(%L::jsonb)$q$, jsonb_build_object('date', d, 'format', 'package', 'athletes', 1, 'game', game,
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 1, 'athletes', 1)),
    'contact', jsonb_build_object('name','Resp Lotado','whatsapp','11900000092'), 'acceptTerms', true)), 'horário já está reservado');
  -- às 08:00 do mesmo dia ainda dá
  perform public.create_booking_request(jsonb_build_object('date', d, 'format', 'package', 'athletes', 1, 'game', game || '{"startTime":"08:00"}',
    'cart', jsonb_build_array(jsonb_build_object('itemId', vid, 'quantity', 1, 'athletes', 1)),
    'contact', jsonb_build_object('name','Resp Lotado','whatsapp','11900000092'), 'acceptTerms', true));
  raise notice 'ok 20b: horário lotado recusado; outro horário do mesmo dia aceito';
end $$;
reset role;

-- fotos: rascunho privado, publicação, permissões
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare m uuid; n int;
begin
  insert into storage.objects (bucket_id, name) values ('privado', 'home/rascunho-teste.jpg');
  insert into public.media_assets (kind, storage_path, width, height, alt, is_public, storage_bucket, section, title)
    values ('photo', 'home/rascunho-teste.jpg', 2400, 1600, 'Rascunho', false, 'privado', 'home', 'Rascunho') returning id into m;
  assert (select updated_by from public.media_assets where id = m) = 'bbbbbbbb-0000-4000-8000-000000000002', 'quem alterou vem do banco';
  perform pg_temp.expect_error(format('update public.media_assets set is_public = true where id = %L', m), 'media_public_bucket');
  update storage.objects set bucket_id = 'media' where bucket_id = 'privado' and name = 'home/rascunho-teste.jpg';
  update public.media_assets set is_public = true, storage_bucket = 'media', published_at = now() where id = m;
  update public.catalog_items set unit_cents = 1 where slug = 'video-do-jogo';
  get diagnostics n = row_count; assert n = 0, 'operador não altera preço';
  insert into public.site_images (key, media_id) values ('fechamento', m) on conflict (key) do update set media_id = excluded.media_id;
  raise notice 'ok 20c: rascunho no bucket privado; só publica no público; operador gerencia fotos mas não preços';
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000003';
do $$
declare n int;
begin
  select count(*) into n from storage.objects where bucket_id = 'privado'; assert n = 0, 'logado fora da equipe não vê rascunhos';
  perform pg_temp.expect_error($q$insert into storage.objects (bucket_id, name) values ('privado', 'x.jpg')$q$, 'row-level security');
  update public.media_assets set title = 'invadido'; get diagnostics n = row_count; assert n = 0, 'logado fora da equipe não edita fotos';
  raise notice 'ok 20d: fora da equipe não lê nem envia rascunhos, nem edita fotos';
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare old int := (select unit_cents from public.catalog_items where slug = 'video-do-jogo');
  hist int := (select unit_cents from public.order_items where name = 'Vídeo do jogo' limit 1);
begin
  update public.catalog_items set unit_cents = 6500 where slug = 'video-do-jogo';
  assert (select unit_cents from public.order_items where name = 'Vídeo do jogo' limit 1) = hist, 'pedido antigo guarda o preço da época';
  update public.catalog_items set unit_cents = old where slug = 'video-do-jogo';
  update public.settings set tiktok = 'gk.midias', logo_path = 'logos/logo-v2.png' where id;
  perform pg_temp.expect_error($q$update public.settings set logo_path = '../../segredo.svg' where id$q$, 'check');
  raise notice 'ok 20e: responsável altera preço sem mudar pedidos antigos; logo só PNG/WebP na pasta logos';
end $$;
reset role;
set role anon;
do $$
begin
  assert (select count(*) from storage.objects where bucket_id = 'privado') = 0, 'visitante não vê rascunhos';
  assert exists (select 1 from public.site_images where key = 'fechamento'), 'imagens da página inicial públicas';
  assert not exists (select 1 from public.media_assets where storage_bucket = 'privado'), 'visitante não vê fotos privadas';
  raise notice 'ok 20f: visitante só vê o que está publicado';
end $$;
reset role;

-- ---------------------------------------------------------------- 21. Pix automático e deslocamento configurável (migração 0015)
create or replace function pg_temp.pedido21(d date, hora text, fone text, email text default 'cliente@teste.com', cep text default null, qtd int default 10)
returns jsonb language sql as $f$
  select public.create_booking_request(jsonb_build_object('date', d, 'format', 'single',
    'game', jsonb_build_object('sport','Futsal','startTime',hora,'category','Sub-15','team','Time 21','championship','Copa','venueName','Ginásio',
                               'address','Rua do Teste 21, 10 - Cidade','cep',cep),
    'cart', jsonb_build_array(jsonb_build_object('itemId','33333333-3333-4333-8333-333333333333','quantity',qtd)),
    'contact', jsonb_build_object('name','Cliente 21','whatsapp',fone,'email',email), 'acceptTerms', true));
$f$;
grant execute on function pg_temp.pedido21(date, text, text, text, text, int) to anon;
create temp table t21 (k text primary key, code text, tok text);
grant all on t21 to anon, authenticated, service_role;

-- 21a. deslocamento desligado: sem CEP, sem taxa; o exemplo do briefing sem deslocamento
set role anon;
do $$
declare r jsonb; s jsonb := public.get_public_settings();
begin
  assert (s->>'travelEnabled')::boolean = false and (s->>'pixAuto')::boolean = false, 'padrões: deslocamento e Pix automático desligados';
  r := pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 60, '10:00', '11900002101');
  assert (r->'quote'->>'travel')::int = 0 and r->'quote'->>'travelRule' = 'desativado' and (r->'quote'->>'total')::int = 50000, 'sem deslocamento: só serviços';
  assert (r->'quote'->>'deposit')::int = 15000 and (r->'quote'->>'balance')::int = 35000, 'sinal 30% de R$ 500';
  assert r->>'status' = 'requested', 'Pix automático desligado: a equipe aprova como antes';
  raise notice 'ok 21a: deslocamento desligado não pede CEP nem cobra; Pix automático desligado mantém o fluxo antigo';
end $$;
reset role;

-- 21b. deslocamento ligado com taxa fixa (valor definido pelo responsável): exemplo do briefing
update public.travel_settings set enabled = true, method = 'fixed', fixed_fee_cents = 5000, origin_cep = '09750000';
set role anon;
do $$
declare r jsonb;
begin
  perform pg_temp.expect_error($q$select pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 61, '10:00', '11900002102')$q$, 'CEP do local');
  perform pg_temp.expect_error($q$select pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 61, '10:00', '11900002102', 'a@b.com', '123')$q$, 'CEP inválido');
  r := pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 61, '10:00', '11900002102', 'cliente@teste.com', '01001-000');
  assert (r->'quote'->>'travel')::int = 5000 and r->'quote'->>'travelRule' = 'taxa_fixa', 'taxa fixa';
  assert (r->'quote'->>'total')::int = 55000 and (r->'quote'->>'deposit')::int = 16500 and (r->'quote'->>'balance')::int = 38500, 'R$ 500 + R$ 50 = R$ 550; sinal R$ 165; restante R$ 385';
  insert into t21 values ('fixa', r->>'code', r->>'token');
  assert (public.get_order_for_customer(r->>'code', r->>'token')->>'travelRule') = 'taxa_fixa', 'regra gravada no pedido';
end $$;
reset role;
-- mudar a configuração não mexe no pedido já feito
update public.travel_settings set fixed_fee_cents = 9000;
do $$ begin
  assert (select travel_cents = 5000 and total_cents = 55000 and venue_cep = '01001000' from public.orders where code = (select code from t21 where k = 'fixa')), 'pedido antigo guarda o valor da época';
  assert (select base_lat is null from public.travel_settings), 'CEP de origem novo apaga as coordenadas antigas';
  raise notice 'ok 21b: taxa fixa exige CEP válido, entra no total e no sinal; mudança não altera pedidos antigos';
end $$;

-- 21c. por km sem cotação: fica "a calcular" (a equipe confere) mesmo com Pix na hora; e-mail não é mais exigido
update public.travel_settings set method = 'per_km';
update public.settings set pix_auto = true, pix_hold_minutes = 30;
set role anon;
do $$
declare r jsonb;
begin
  r := pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 62, '10:00', '11900002103', null, '01001000');
  assert r->'quote'->>'travelStatus' = 'pending' and r->>'status' = 'requested', 'deslocamento a calcular: passa pela equipe';
  raise notice 'ok 21c: deslocamento a calcular continua passando pela equipe; e-mail opcional';
end $$;
reset role;

-- 21d. Pix na hora, direto na chave da GK: horário segurado, BR Code gerado no servidor com o valor do pedido
update public.travel_settings set enabled = false;
set role anon;
do $$
declare r jsonb; p jsonb; x jsonb;
begin
  r := pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 63, '15:00', '11900002104');
  assert r->>'status' = 'awaiting_deposit' and (r->>'holdUntil')::timestamptz between now() + interval '29 minutes' and now() + interval '31 minutes', 'segurado por 30 min';
  insert into t21 values ('auto', r->>'code', r->>'token');
  p := public.get_order_payment_info(r->>'code', r->>'token');
  assert (p->'due'->>'auto')::boolean and (p->'due'->>'amount')::int = 15000, 'sinal devido: R$ 150';
  x := public.prepare_pix_payment(r->>'code', r->>'token');
  assert x->>'status' = 'pending' and (x->>'amount')::int = 15000 and x->>'receiverName' = 'GK MIDIAS', 'Pix aberto: ' || x::text;
  assert x->>'pixCopyPaste' = public.pix_brcode('+5511999999999', 'GK MIDIAS', 'SAO PAULO', 15000, x->>'txid'), 'BR Code com a chave e o valor do pedido';
  assert x->>'pixCopyPaste' like '%0014br.gov.bcb.pix0114+5511999999999%' and x->>'pixCopyPaste' like '%5406150.00%' and x->>'pixCopyPaste' not ilike '%mercadopago%', 'chave da GK, valor exato, sem intermediário';
  assert x->>'txid' = replace(r->>'code', '-', '') || 'S1', 'identificador do pedido no Pix';
  assert (public.prepare_pix_payment(r->>'code', r->>'token'))->>'paymentId' = x->>'paymentId', 'recarregar devolve o mesmo Pix';
  perform pg_temp.expect_error(format('select public.prepare_pix_payment(%L, %L)', r->>'code', 'errado'), 'não encontrado');
  perform pg_temp.expect_error(format('select public.proof_target(%L, %L, %L)', r->>'code', r->>'token', repeat('a', 64)), 'permission denied');
  perform pg_temp.expect_error(format('select public.register_payment_proof(%L, %L, %L, %L, %L, 1)', r->>'code', r->>'token', 'x', repeat('a', 64), 'image/png'), 'permission denied');
  perform pg_temp.expect_error(format('select public.prepare_deposit_pix(%L, %L)', r->>'code', r->>'token'), 'permission denied');
  perform pg_temp.expect_error(format('select public.review_pix_payment(%L, true, %L, null)', x->>'paymentId', 'E1234567'), 'permission denied');
  perform pg_temp.expect_error($q$update public.payments set status = 'confirmed'$q$, 'permission denied');
  raise notice 'ok 21d: Pix direto gerado no servidor (chave, valor, identificador); visitante não chama as funções internas';
end $$;
reset role;

-- 21e. comprovante: aguardando conferência, horário continua guardado, comprovante repetido recusado
set role service_role;
do $$
declare c text := (select code from t21 where k = 'auto'); t text := (select tok from t21 where k = 'auto'); g jsonb; r jsonb;
begin
  g := public.proof_target(c, t, repeat('1', 64));
  perform pg_temp.expect_error(format('select public.register_payment_proof(%L, %L, %L, %L, %L, 1000)', c, t, 'outro/arquivo.jpg', repeat('1', 64), 'image/jpeg'), 'Arquivo inválido');
  r := public.register_payment_proof(c, t, (g->>'orderId') || '/' || gen_random_uuid() || '.jpg', repeat('1', 64), 'image/jpeg', 1000);
  assert r->>'status' = 'under_review', 'aguardando conferência';
  perform pg_temp.expect_error(format('select public.register_payment_proof(%L, %L, %L, %L, %L, 1000)', c, t, (g->>'orderId') || '/' || gen_random_uuid() || '.jpg', repeat('2', 64), 'image/jpeg'), 'em conferência');
  assert (select hold_expires_at > now() + interval '47 hours' from public.events where order_id = (g->>'orderId')::uuid), 'horário guardado durante a conferência';
  assert exists (select 1 from public.notifications where order_id = (g->>'orderId')::uuid and template = 'payment_proof'), 'Studio avisado';
end $$;
reset role;
update public.events set hold_expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = (select code from t21 where k = 'auto'));
select public.expire_holds();
do $$ begin
  assert (select status from public.orders where code = (select code from t21 where k = 'auto')) = 'awaiting_deposit', 'comprovante em conferência não deixa o horário vencer';
end $$;
set role anon;
do $$
declare c text := (select code from t21 where k = 'auto'); t text := (select tok from t21 where k = 'auto'); x jsonb; o jsonb; r jsonb;
begin
  x := public.prepare_pix_payment(c, t);
  assert x->>'status' = 'under_review' and x->>'pixCopyPaste' is null, 'página mostra "aguardando conferência"';
  o := public.get_order_for_customer(c, t);
  assert o->'payments'->-1->>'status' = 'under_review' and (o->'payments'->-1->>'proofSent')::boolean, 'cliente vê a conferência';
  -- o mesmo comprovante em outro pedido
  r := pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 65, '15:00', '11900002106');
  insert into t21 values ('outro', r->>'code', r->>'token');
  perform public.prepare_pix_payment(r->>'code', r->>'token');
end $$;
reset role;
set role service_role;
do $$ begin
  perform pg_temp.expect_error(format('select public.proof_target(%L, %L, %L)', (select code from t21 where k = 'outro'), (select tok from t21 where k = 'outro'), repeat('1', 64)), 'já foi enviado');
  raise notice 'ok 21e: comprovante põe em conferência, segura o horário, avisa o Studio; o mesmo comprovante não serve para outro pedido';
end $$;
reset role;

-- 21f. conferência: só o responsável; recusa com motivo; o mesmo Pix volta; confirmação exige o identificador da transação
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare pid uuid := (select p.id from public.payments p join public.orders o on o.id = p.order_id where o.code = (select code from t21 where k = 'auto') and p.status = 'under_review');
begin
  perform pg_temp.expect_error(format('select public.review_pix_payment(%L, true, %L, null)', pid, 'E00000000202612041200ABCDEF123456'), 'Só o responsável');
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare pid uuid := (select p.id from public.payments p join public.orders o on o.id = p.order_id where o.code = (select code from t21 where k = 'auto') and p.status = 'under_review');
begin
  perform pg_temp.expect_error(format('select public.review_pix_payment(%L, false, null, %L)', pid, 'não'), 'motivo');
  assert public.review_pix_payment(pid, false, null, 'Não encontrei o Pix no extrato') = 'rejected', 'recusado';
end $$;
reset role;
set role anon;
do $$
declare c text := (select code from t21 where k = 'auto'); t text := (select tok from t21 where k = 'auto'); o jsonb; x jsonb;
begin
  o := public.get_order_for_customer(c, t);
  assert o->'payments'->-1->>'reviewNote' = 'Não encontrei o Pix no extrato', 'cliente vê o motivo';
  x := public.prepare_pix_payment(c, t);
  assert x->>'status' = 'pending' and x->>'txid' = replace(c, '-', '') || 'S1' and x->>'rejectedNote' is not null, 'o mesmo Pix volta a valer';
end $$;
reset role;
set role service_role;
do $$
declare c text := (select code from t21 where k = 'auto'); t text := (select tok from t21 where k = 'auto'); g jsonb;
begin
  g := public.proof_target(c, t, repeat('3', 64));
  perform public.register_payment_proof(c, t, (g->>'orderId') || '/' || gen_random_uuid() || '.pdf', repeat('3', 64), 'application/pdf', 2000);
end $$;
reset role;
-- a chave muda depois: o pagamento guarda a chave usada
update public.settings set pix_key_type = 'email', pix_key = 'Financeiro@GKmidias.com.br';
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare c text := (select code from t21 where k = 'auto'); pid uuid := (select p.id from public.payments p join public.orders o on o.id = p.order_id where o.code = (select code from t21 where k = 'auto') and p.status = 'under_review');
begin
  perform pg_temp.expect_error(format('select public.review_pix_payment(%L, true, %L, null)', pid, 'abc'), 'identificador da transação');
  assert public.review_pix_payment(pid, true, 'e0000000 0202612041200abcdef123456', 'Conferido no app do banco') = 'confirmed', 'confirmado';
  assert (select o.status = 'confirmed' and e.status = 'confirmed' and p.status = 'confirmed' and p.provider_payment_id = 'E00000000202612041200ABCDEF123456'
          and p.pix_key = '+5511999999999' and p.reviewed_by is not null and p.confirmed_at is not null
          from public.orders o join public.events e on e.order_id = o.id join public.payments p on p.order_id = o.id where o.code = c and p.id = pid), 'pedido, agenda e pagamento confirmados, com retrato da chave';
end $$;
reset role;
set role anon;
do $$
declare x jsonb := public.prepare_pix_payment((select code from t21 where k = 'auto'), (select tok from t21 where k = 'auto'));
begin
  assert x->>'kind' = 'balance' and (x->>'amount')::int = 35000 and x->>'pixCopyPaste' like '%financeiro@gkmidias.com.br%', 'saldo (70%) na chave nova: ' || x::text;
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare pid uuid;
begin
  -- a mesma transferência não confirma outro pedido
  pid := (select p.id from public.payments p join public.orders o on o.id = p.order_id where o.code = (select code from t21 where k = 'outro') and p.status = 'pending');
  perform pg_temp.expect_error(format('select public.review_pix_payment(%L, true, %L, null)', pid, 'E00000000202612041200ABCDEF123456'), 'já confirmou');
  raise notice 'ok 21f: só o responsável confere; recusa com motivo reabre o mesmo Pix; confirmação exige identificador único; chave antiga preservada';
end $$;
reset role;

-- 21g. prazo vencido e pagamento depois do prazo
set role anon;
do $$
declare r jsonb;
begin
  r := pg_temp.pedido21((now() at time zone 'America/Sao_Paulo')::date + 64, '15:00', '11900002105');
  insert into t21 values ('vence', r->>'code', r->>'token');
  perform public.prepare_pix_payment(r->>'code', r->>'token');
end $$;
reset role;
update public.events set hold_expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = (select code from t21 where k = 'vence'));
update public.payments set expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = (select code from t21 where k = 'vence'));
do $$
declare c text := (select code from t21 where k = 'vence'); d date := (now() at time zone 'America/Sao_Paulo')::date + 64;
begin
  assert (select status from public.get_availability(d, d)) = 'available', 'reserva vencida não ocupa a agenda';
  perform public.expire_holds();
  assert (select o.status::text || p.status::text from public.orders o join public.payments p on p.order_id = o.id where o.code = c) = 'requestedexpired', 'horário liberado e Pix vencido';
end $$;
set role anon;
do $$
declare c text := (select code from t21 where k = 'vence'); t text := (select tok from t21 where k = 'vence'); x jsonb;
begin
  x := public.prepare_pix_payment(c, t);
  assert x->>'txid' like '%S2', 'novo Pix (segunda tentativa)';
end $$;
reset role;
do $$ begin
  assert (select status from public.orders where code = (select code from t21 where k = 'vence')) = 'awaiting_deposit', 'novo Pix segura de novo';
end $$;
-- vence de novo e dois jogos confirmados ocupam o horário; o cliente pagou o Pix vencido e manda o comprovante
update public.events set hold_expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = (select code from t21 where k = 'vence'));
update public.payments set expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = (select code from t21 where k = 'vence'));
select public.expire_holds();
insert into public.events (title, status, period)
select 'Ocupado 21', 'confirmed'::public.event_status, public.order_period(o) from public.orders o where code = (select code from t21 where k = 'vence')
union all select 'Ocupado 21b', 'confirmed'::public.event_status, public.order_period(o) from public.orders o where code = (select code from t21 where k = 'vence');
set role service_role;
do $$
declare c text := (select code from t21 where k = 'vence'); t text := (select tok from t21 where k = 'vence'); g jsonb;
begin
  g := public.proof_target(c, t, repeat('4', 64));
  perform public.register_payment_proof(c, t, (g->>'orderId') || '/' || gen_random_uuid() || '.png', repeat('4', 64), 'image/png', 3000);
end $$;
reset role;
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare c text := (select code from t21 where k = 'vence'); pid uuid := (select p.id from public.payments p join public.orders o on o.id = p.order_id where o.code = (select code from t21 where k = 'vence') and p.status = 'under_review');
begin
  assert public.review_pix_payment(pid, true, 'E99999999202612041200ABCDEF999999', null) = 'late_conflict', 'pago depois do prazo com horário ocupado';
  assert (select status from public.orders where code = c) = 'requested', 'não confirma por cima de outro jogo';
  assert exists (select 1 from public.notifications n join public.orders o on o.id = n.order_id where o.code = c and n.template = 'payment_needs_action'), 'equipe avisada para combinar ou devolver';
  raise notice 'ok 21g: prazo vencido libera o horário; novo Pix segura de novo; pagamento depois do prazo com horário ocupado avisa a equipe';
end $$;
reset role;
delete from public.events where title in ('Ocupado 21', 'Ocupado 21b');

-- 21h. só o responsável liga o Pix automático e mexe no deslocamento
set role authenticated;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000002';
do $$
declare n int;
begin
  update public.settings set pix_auto = true; get diagnostics n = row_count; assert n = 0, 'operador não liga o Pix automático';
  update public.travel_settings set enabled = true; get diagnostics n = row_count; assert n = 0, 'operador não liga o deslocamento';
  assert (select count(*) from public.payments) > 0, 'operador vê os pagamentos';
end $$;
set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
do $$
declare n int;
begin
  update public.settings set pix_hold_minutes = 20 where id; 
exception when check_violation then
  update public.settings set pix_hold_minutes = 60 where id; get diagnostics n = row_count; assert n = 1, 'responsável altera o prazo';
  raise notice 'ok 21h: só o responsável liga o Pix automático e o deslocamento; prazo mínimo de 30 min';
end $$;
reset role;

-- ---------------------------------------------------------------- 22. BR Code do Pix e chave Pix (migração 0018)
do $$
begin
  -- os mesmos códigos que packages/core/src/pix.ts gera (inclui o exemplo do manual do BR Code)
  assert public.pix_brcode('123e4567-e12b-12d1-a456-426655440000', 'Fulano de Tal', 'BRASILIA', null, null)
    = '00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913FULANO DE TAL6008BRASILIA62070503***6304F012', 'exemplo do Banco Central';
  assert public.pix_crc16('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304') = '1D3D', 'CRC do manual';
  assert public.pix_brcode('+5511999999999', 'GK Mídias', 'São Paulo', 13500, 'GKAB12CDS1')
    = '00020126360014br.gov.bcb.pix0114+55119999999995204000053039865406135.005802BR5909GK MIDIAS6009SAO PAULO62140510GKAB12CDS163043F78', 'sinal de R$ 135 (R$ 450 com deslocamento)';
  assert public.pix_brcode('contato@gkmidias.com.br', 'Kaique Gonçalves da Silva Júnior', 'São Bernardo do Campo', 16500, 'GK8SXD66S2')
    = '00020126450014br.gov.bcb.pix0123contato@gkmidias.com.br5204000053039865406165.005802BR5925KAIQUE GONCALVES DA SILVA6015SAO BERNARDO DO62140510GK8SXD66S26304BA95', 'nome e cidade cortados no limite do padrão';
  -- chaves aceitas e normalizadas no formato do DICT
  assert public.pix_key_normalize('cpf', '529.982.247-25') = '52998224725', 'CPF';
  assert public.pix_key_normalize('cnpj', '11.222.333/0001-81') = '11222333000181', 'CNPJ';
  assert public.pix_key_normalize('phone', '(11) 99999-9999') = '+5511999999999' and public.pix_key_normalize('phone', '+55 11 99999-9999') = '+5511999999999', 'celular';
  assert public.pix_key_normalize('email', ' Contato@GKmidias.com.br ') = 'contato@gkmidias.com.br', 'e-mail';
  assert public.pix_key_normalize('evp', '123E4567-E12B-12D1-A456-426655440000') = '123e4567-e12b-12d1-a456-426655440000', 'aleatória';
  perform pg_temp.expect_error($q$select public.pix_key_normalize('cpf', '111.111.111-11')$q$, 'CPF inválido');
  perform pg_temp.expect_error($q$select public.pix_key_normalize('cnpj', '11.222.333/0001-82')$q$, 'CNPJ inválido');
  perform pg_temp.expect_error($q$select public.pix_key_normalize('phone', '9999-9999')$q$, 'Celular inválido');
  perform pg_temp.expect_error($q$select public.pix_key_normalize('email', 'sem-arroba')$q$, 'E-mail inválido');
  perform pg_temp.expect_error($q$select public.pix_key_normalize('evp', 'abc')$q$, 'aleatória inválida');
  perform pg_temp.expect_error($q$select public.pix_key_normalize(null, 'x@y.com')$q$, 'tipo da chave');
  -- configurações: a chave é salva normalizada; Pix na hora exige chave, nome e cidade
  update public.settings set pix_key_type = 'cpf', pix_key = '529.982.247-25';
  assert (select pix_key from public.settings) = '52998224725', 'chave salva normalizada';
  perform pg_temp.expect_error($q$update public.settings set pix_key_type = 'cpf', pix_key = '123'$q$, 'CPF inválido');
  perform pg_temp.expect_error($q$update public.settings set pix_auto = true, pix_key = null$q$, 'cadastre a chave Pix');
  assert exists (select 1 from public.audit_log where table_name = 'settings' and new_data ->> 'pix_key' = '52998224725'), 'troca da chave registrada no histórico';
  raise notice 'ok 22: BR Code idêntico ao do site e ao exemplo do Banco Central; chaves CPF, CNPJ, celular, e-mail e aleatória validadas; histórico da chave';
end $$;
