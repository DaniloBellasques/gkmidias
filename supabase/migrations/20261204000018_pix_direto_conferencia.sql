-- GK Mídias — Pix direto na chave da GK, com comprovante e conferência no Studio (04/12/2026), parte 2 de 2.
-- Briefing "Correção do Pix e segurança do Supabase":
--  * o Pix do sinal (e do saldo) é um BR Code (padrão EMV do Banco Central) montado AQUI, no servidor, com a chave
--    Pix cadastrada pelo responsável: o dinheiro cai direto na conta dona da chave, sem intermediário e sem taxa;
--  * o valor vem sempre do pedido gravado (30% do total com deslocamento); o navegador não escolhe valor;
--  * o cliente envia o comprovante; o pagamento fica "aguardando conferência" e SÓ o responsável confirma,
--    informando o identificador da transação (E2E) visto no banco. Comprovante nunca confirma nada sozinho;
--  * o mesmo comprovante (mesmo arquivo) e o mesmo identificador de transação não servem para dois pagamentos;
--  * cada pagamento guarda a chave, o nome e a cidade usados: trocar a chave depois não muda o histórico;
--  * o Mercado Pago sai do fluxo do Pix (nenhum pagamento passou por ele em produção). Só acrescenta.

-- ------------------------------------------------------------------ chave Pix: tipo e validação
alter table public.settings add column pix_key_type text check (pix_key_type in ('cpf', 'cnpj', 'phone', 'email', 'evp'));
comment on column public.settings.pix_key_type is 'Tipo da chave Pix: cpf, cnpj, phone (celular, +55DDNNNNNNNNN), email ou evp (aleatória).';
comment on column public.settings.pix_auto is 'Pix na hora: o horário fica segurado e o Pix do sinal (direto na chave da GK) aparece logo após o pedido.';

create or replace function public.cpf_valid(d text) returns boolean
language plpgsql immutable set search_path = public as $$
declare s int; r int; i int;
begin
  if d !~ '^\d{11}$' or d ~ '^(\d)\1{10}$' then return false; end if;
  s := 0; for i in 1..9 loop s := s + substr(d, i, 1)::int * (11 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  if r <> substr(d, 10, 1)::int then return false; end if;
  s := 0; for i in 1..10 loop s := s + substr(d, i, 1)::int * (12 - i); end loop;
  r := (s * 10) % 11; if r = 10 then r := 0; end if;
  return r = substr(d, 11, 1)::int;
end $$;

create or replace function public.cnpj_valid(d text) returns boolean
language plpgsql immutable set search_path = public as $$
declare w1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2]; w2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2]; s int; r int; i int;
begin
  if d !~ '^\d{14}$' or d ~ '^(\d)\1{13}$' then return false; end if;
  s := 0; for i in 1..12 loop s := s + substr(d, i, 1)::int * w1[i]; end loop;
  r := s % 11; r := case when r < 2 then 0 else 11 - r end;
  if r <> substr(d, 13, 1)::int then return false; end if;
  s := 0; for i in 1..13 loop s := s + substr(d, i, 1)::int * w2[i]; end loop;
  r := s % 11; r := case when r < 2 then 0 else 11 - r end;
  return r = substr(d, 14, 1)::int;
end $$;

-- devolve a chave no formato do DICT (o mesmo que o banco usa) ou recusa com a explicação
create or replace function public.pix_key_normalize(p_type text, p_key text) returns text
language plpgsql immutable set search_path = public as $$
declare k text := btrim(coalesce(p_key, '')); d text := regexp_replace(coalesce(p_key, ''), '\D', '', 'g');
begin
  if k = '' then raise exception 'Informe a chave Pix'; end if;
  case p_type
    when 'cpf' then
      if not public.cpf_valid(d) then raise exception 'CPF inválido: confira os 11 números da chave'; end if;
      return d;
    when 'cnpj' then
      if not public.cnpj_valid(d) then raise exception 'CNPJ inválido: confira os 14 números da chave'; end if;
      return d;
    when 'phone' then
      if length(d) in (12, 13) and d like '55%' then d := substr(d, 3); end if;
      if length(d) not in (10, 11) or substr(d, 1, 1) = '0' then raise exception 'Celular inválido: informe DDD e número (ex.: 11 99999-9999)'; end if;
      return '+55' || d;
    when 'email' then
      k := lower(k);
      if length(k) > 77 or k !~ '^[a-z0-9._%+\-]+@[a-z0-9\-]+(\.[a-z0-9\-]+)*\.[a-z]{2,}$' then raise exception 'E-mail inválido para chave Pix'; end if;
      return k;
    when 'evp' then
      k := lower(k);
      if k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Chave aleatória inválida: são 32 letras e números com hífens'; end if;
      return k;
    else
      raise exception 'Escolha o tipo da chave Pix (CPF, CNPJ, celular, e-mail ou aleatória)';
  end case;
end $$;

-- ------------------------------------------------------------------ BR Code (padrão EMV do Pix, Banco Central)
-- Mesmo algoritmo de packages/core/src/pix.ts (os testes conferem que os dois geram o mesmo código).
create or replace function public.pix_text(s text, max_len integer) returns text
language sql immutable set search_path = public as $$
  select btrim(left(btrim(regexp_replace(regexp_replace(upper(translate(coalesce(s, ''),
    'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ',
    'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnYyy')), '[^A-Z0-9 .\-]', '', 'g'), '\s+', ' ', 'g')), max_len));
$$;

-- CRC16-CCITT (polinômio 0x1021, início 0xFFFF), campo 63
create or replace function public.pix_crc16(payload text) returns text
language plpgsql immutable set search_path = public as $$
declare crc integer := 65535; b bytea := convert_to(payload, 'UTF8'); i integer; j integer;
begin
  for i in 0 .. length(b) - 1 loop
    crc := crc # (get_byte(b, i) << 8);
    for j in 1 .. 8 loop
      if (crc & 32768) <> 0 then crc := ((crc << 1) # 4129) & 65535; else crc := (crc << 1) & 65535; end if;
    end loop;
  end loop;
  return upper(lpad(to_hex(crc), 4, '0'));
end $$;

create or replace function public.pix_field(id text, v text) returns text
language sql immutable set search_path = public as $$ select id || lpad(length(v)::text, 2, '0') || v $$;

create or replace function public.pix_brcode(p_key text, p_name text, p_city text, p_amount_cents integer, p_txid text) returns text
language plpgsql immutable set search_path = public as $$
declare
  n text := public.pix_text(p_name, 25);
  c text := public.pix_text(p_city, 15);
  id text := left(regexp_replace(coalesce(p_txid, ''), '[^A-Za-z0-9]', '', 'g'), 25);
  body text;
begin
  if coalesce(btrim(p_key), '') = '' then raise exception 'Chave Pix não configurada'; end if;
  if n = '' or c = '' then raise exception 'Nome e cidade do recebedor são obrigatórios'; end if;
  if p_amount_cents is not null and p_amount_cents <= 0 then raise exception 'Valor inválido'; end if;
  if id = '' then id := '***'; end if;
  body := public.pix_field('00', '01')
       || public.pix_field('26', public.pix_field('00', 'br.gov.bcb.pix') || public.pix_field('01', btrim(p_key)))
       || public.pix_field('52', '0000')
       || public.pix_field('53', '986')
       || case when p_amount_cents is null then '' else public.pix_field('54', to_char(p_amount_cents / 100.0, 'FM999999990.00')) end
       || public.pix_field('58', 'BR')
       || public.pix_field('59', n)
       || public.pix_field('60', c)
       || public.pix_field('62', public.pix_field('05', id))
       || '6304';
  return body || public.pix_crc16(body);
end $$;

-- chave salva sempre normalizada; Pix na hora só com chave, nome e cidade cadastrados
create or replace function public.settings_pix_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.pix_key is not null and (tg_op = 'INSERT' or new.pix_key is distinct from old.pix_key or new.pix_key_type is distinct from old.pix_key_type) then
    new.pix_key := public.pix_key_normalize(new.pix_key_type, new.pix_key);
  end if;
  if new.pix_receiver_name is not null and public.pix_text(new.pix_receiver_name, 25) = '' then raise exception 'Nome do recebedor inválido'; end if;
  if new.pix_city is not null and public.pix_text(new.pix_city, 15) = '' then raise exception 'Cidade do recebedor inválida'; end if;
  if new.pix_auto and (new.pix_key is null or new.pix_receiver_name is null or new.pix_city is null) then
    raise exception 'Para gerar o Pix na hora, cadastre a chave Pix, o nome e a cidade do recebedor';
  end if;
  return new;
end $$;
create trigger settings_pix_guard before insert or update on public.settings for each row execute function public.settings_pix_guard();

-- ------------------------------------------------------------------ pagamentos: retrato da chave, comprovante e conferência
alter table public.payments
  add column pix_key text,
  add column pix_receiver_name text,
  add column pix_city text,
  add column pix_txid text,
  add column proof_path text,
  add column proof_sha256 text check (proof_sha256 is null or proof_sha256 ~ '^[0-9a-f]{64}$'),
  add column proof_mime text check (proof_mime is null or proof_mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  add column proof_size integer check (proof_size is null or proof_size between 1 and 5242880),
  add column proof_submitted_at timestamptz,
  add column review_note text check (review_note is null or length(review_note) <= 300),
  add column reviewed_by uuid references public.staff (id) on delete set null,
  add column reviewed_at timestamptz;
comment on column public.payments.pix_key is 'Chave Pix usada neste pagamento (retrato: mudar a chave nas configurações não altera pagamentos antigos).';
comment on column public.payments.provider_payment_id is 'pix_direto: identificador da transação (E2E) informado pelo responsável ao conferir; mercadopago: id do Mercado Pago; manual: interno.';

-- o mesmo arquivo de comprovante não serve para dois pagamentos
create unique index payments_proof_unique on public.payments (proof_sha256) where proof_sha256 is not null;
-- uma cobrança aberta (gerada ou em conferência) por pedido e tipo
drop index public.payments_one_pending;
create unique index payments_one_open on public.payments (order_id, kind) where status in ('pending', 'under_review');

-- comprovantes: bucket PRIVADO; ninguém de fora lê ou envia direto (o envio passa pela função payment-proof)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comprovantes', 'comprovantes', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "comprovantes: equipe lê" on storage.objects for select to authenticated
  using (bucket_id = 'comprovantes' and public.is_staff());

-- comprovante enviado aparece no Studio na hora
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'payments') then
    execute 'alter publication supabase_realtime add table public.payments';
  end if;
end $$;

-- ------------------------------------------------------------------ reservas: comprovante em conferência segura o horário
create or replace function public.expire_holds() returns integer
language plpgsql volatile security definer set search_path = public as $$
declare n integer;
begin
  with expired as (
    update public.events e set status = 'cancelled'
    where e.status = 'hold' and e.hold_expires_at < now()
      and not exists (select 1 from public.payments p where p.order_id = e.order_id and p.status = 'under_review')
    returning e.id, e.order_id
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

-- ------------------------------------------------------------------ Pix do pedido (página do cliente)
-- Confere o link do pedido e devolve o Pix aberto do que falta pagar (sinal ou saldo). Se não houver,
-- gera um BR Code novo na chave cadastrada, com o valor do pedido gravado, e guarda o retrato da chave.
create or replace function public.prepare_pix_payment(order_code text, token text)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  cfg public.settings;
  o public.orders;
  p public.payments;
  received integer;
  v_kind public.payment_kind;
  due integer;
  until_ts timestamptz;
  attempt integer;
  txid text;
begin
  select * into cfg from public.settings where id;
  perform public.expire_holds();
  select * into o from public.orders
  where code = upper(order_code) and access_token_hash = encode(digest(token, 'sha256'), 'hex')
  for update;
  if not found then raise exception 'Pedido não encontrado'; end if;

  -- prazo venceu sem pagamento (Pix na hora): segura de novo, se o horário ainda estiver livre
  if o.status = 'requested' and cfg.pix_auto and o.travel_status = 'ok'
     and exists (select 1 from public.payments where order_id = o.id and kind = 'deposit' and status in ('expired', 'rejected')) then
    if lower(public.order_period(o)) <= now() then raise exception 'O horário desse jogo já passou'; end if;
    if not public.slot_available(public.order_period(o), o.id) then
      raise exception 'Esse horário foi ocupado enquanto o Pix estava em aberto. Fale com a GK pelo WhatsApp para escolher outro.';
    end if;
    perform public.hold_order_slot(o.id, 'hold', now() + make_interval(mins => cfg.pix_hold_minutes));
    update public.orders set status = 'awaiting_deposit' where id = o.id;
    insert into public.order_status_history (order_id, from_status, to_status, note)
    values (o.id, 'requested', 'awaiting_deposit', 'Cliente gerou novo Pix; horário segurado de novo');
    o.status := 'awaiting_deposit';
  end if;

  select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
  if o.status = 'awaiting_deposit' then
    v_kind := 'deposit'; due := o.deposit_cents - received;
    select hold_expires_at into until_ts from public.events where order_id = o.id and status = 'hold' order by created_at desc limit 1;
  elsif o.status = 'confirmed' and received < o.total_cents then
    v_kind := 'balance'; due := o.total_cents - received; until_ts := null;
  else
    raise exception 'Este pedido não tem pagamento em aberto agora.';
  end if;
  if due <= 0 then raise exception 'Este pagamento já foi feito.'; end if;

  -- cobrança aberta: devolve a mesma (dois cliques não geram dois Pix)
  select * into p from public.payments where order_id = o.id and kind = v_kind and status in ('pending', 'under_review') for update;
  if found then
    if p.status = 'under_review' then
      return jsonb_build_object('paymentId', p.id, 'kind', p.kind, 'status', p.status, 'amount', p.amount_cents,
        'receiverName', p.pix_receiver_name, 'txid', p.pix_txid, 'expiresAt', p.expires_at, 'proofSent', true);
    elsif p.provider = 'pix_direto' and p.amount_cents = due and (p.expires_at is null or p.expires_at > now()) then
      return jsonb_build_object('paymentId', p.id, 'kind', p.kind, 'status', p.status, 'amount', p.amount_cents,
        'pixCopyPaste', p.pix_copy_paste, 'receiverName', p.pix_receiver_name, 'txid', p.pix_txid,
        'expiresAt', p.expires_at, 'proofSent', false);
    end if;
    -- valor mudou (desconto da equipe), prazo antigo ou cobrança de outro meio (Mercado Pago, sem uso): encerra
    update public.payments set status = 'expired' where id = p.id;
  end if;

  -- comprovante recusado: o mesmo Pix volta a valer (o cliente pode pagar ou mandar o comprovante certo)
  select * into p from public.payments
  where order_id = o.id and kind = v_kind and provider = 'pix_direto' and status = 'rejected' and amount_cents = due
  order by created_at desc limit 1 for update;
  if found then
    update public.payments set status = 'pending', expires_at = until_ts where id = p.id returning * into p;
    return jsonb_build_object('paymentId', p.id, 'kind', p.kind, 'status', p.status, 'amount', p.amount_cents,
      'pixCopyPaste', p.pix_copy_paste, 'receiverName', p.pix_receiver_name, 'txid', p.pix_txid,
      'expiresAt', p.expires_at, 'proofSent', false, 'rejectedNote', p.review_note);
  end if;

  if cfg.pix_key is null or cfg.pix_receiver_name is null or cfg.pix_city is null then
    raise exception 'A GK ainda não cadastrou a chave Pix. Fale com a GK pelo WhatsApp.';
  end if;

  select count(*) + 1 into attempt from public.payments where order_id = o.id and kind = v_kind;
  txid := replace(o.code, '-', '') || case when v_kind = 'deposit' then 'S' else 'R' end || attempt;
  insert into public.payments (order_id, kind, amount_cents, status, provider, expires_at,
                               pix_key, pix_receiver_name, pix_city, pix_txid, pix_copy_paste)
  values (o.id, v_kind, due, 'pending', 'pix_direto', until_ts,
          cfg.pix_key, cfg.pix_receiver_name, cfg.pix_city, txid,
          public.pix_brcode(cfg.pix_key, cfg.pix_receiver_name, cfg.pix_city, due, txid))
  returning * into p;

  return jsonb_build_object('paymentId', p.id, 'kind', p.kind, 'status', p.status, 'amount', p.amount_cents,
    'pixCopyPaste', p.pix_copy_paste, 'receiverName', p.pix_receiver_name, 'txid', p.pix_txid,
    'expiresAt', p.expires_at, 'proofSent', false);
end $$;
grant execute on function public.prepare_pix_payment(text, text) to anon, authenticated;

-- qual pagamento recebe o comprovante: o Pix direto aberto ou vencido mais recente (pagamento depois do prazo também vale)
create or replace function public.proof_target(order_code text, token text, p_sha256 text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare o public.orders; p public.payments; other text;
begin
  select * into o from public.orders
  where code = upper(order_code) and access_token_hash = encode(digest(token, 'sha256'), 'hex');
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.status in ('cancelled', 'declined') then raise exception 'Este pedido foi cancelado. Fale com a GK pelo WhatsApp.'; end if;
  select * into p from public.payments
  where order_id = o.id and provider = 'pix_direto' and status in ('pending', 'expired', 'under_review')
  order by created_at desc limit 1;
  if not found then raise exception 'Não há Pix aberto neste pedido para receber comprovante.'; end if;
  if p.status = 'under_review' then raise exception 'Seu comprovante já está em conferência. A GK avisa assim que confirmar.'; end if;
  select o2.code into other from public.payments p2 join public.orders o2 on o2.id = p2.order_id where p2.proof_sha256 = p_sha256;
  if other is not null then raise exception 'Este comprovante já foi enviado antes. Envie o comprovante deste Pix.'; end if;
  return jsonb_build_object('orderId', o.id, 'paymentId', p.id, 'code', o.code);
end $$;

-- registra o comprovante (chamado pela função payment-proof depois de validar e guardar o arquivo)
create or replace function public.register_payment_proof(order_code text, token text, p_path text, p_sha256 text, p_mime text, p_size integer)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare cfg public.settings; t jsonb; p public.payments;
begin
  select * into cfg from public.settings where id;
  t := public.proof_target(order_code, token, p_sha256);
  if p_path !~ ('^' || (t ->> 'orderId') || '/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$') then raise exception 'Arquivo inválido'; end if;
  update public.payments
  set status = 'under_review', proof_path = p_path, proof_sha256 = p_sha256, proof_mime = p_mime, proof_size = p_size,
      proof_submitted_at = now(), review_note = null, reviewed_by = null, reviewed_at = null
  where id = (t ->> 'paymentId')::uuid
  returning * into p;
  -- enquanto o responsável confere, o horário continua guardado
  update public.events set hold_expires_at = greatest(hold_expires_at, now() + make_interval(hours => cfg.deposit_link_hours))
  where order_id = p.order_id and status = 'hold';
  insert into public.order_status_history (order_id, from_status, to_status, note)
  select o.id, o.status, o.status, 'Cliente enviou o comprovante do Pix (' || case when p.kind = 'deposit' then 'sinal' else 'saldo' end || '); aguardando conferência'
  from public.orders o where o.id = p.order_id;
  insert into public.notifications (order_id, audience, template, payload)
  values (p.order_id, 'staff', 'payment_proof', jsonb_build_object('code', t ->> 'code', 'kind', p.kind, 'amount', p.amount_cents));
  return jsonb_build_object('paymentId', p.id, 'status', p.status);
end $$;

-- conferência do responsável: confirma (com o identificador da transação visto no banco) ou recusa (com o motivo)
create or replace function public.review_pix_payment(p_payment_id uuid, p_approve boolean, p_transaction_id text, p_note text)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  cfg public.settings;
  p public.payments;
  o public.orders;
  tid text := upper(regexp_replace(coalesce(p_transaction_id, ''), '\s', '', 'g'));
  used text;
  res text;
begin
  if not public.is_owner() then raise exception 'Só o responsável confirma ou recusa pagamentos'; end if;
  select * into cfg from public.settings where id;
  select * into p from public.payments where id = p_payment_id for update;
  if not found or p.provider <> 'pix_direto' then raise exception 'Pagamento não encontrado'; end if;
  select * into o from public.orders where id = p.order_id;

  if not p_approve then
    if p.status <> 'under_review' then raise exception 'Só um comprovante em conferência pode ser recusado'; end if;
    if length(btrim(coalesce(p_note, ''))) < 5 then raise exception 'Escreva o motivo da recusa (o cliente vê esse texto)'; end if;
    update public.payments set status = 'rejected', review_note = btrim(p_note), reviewed_by = sid, reviewed_at = now() where id = p.id;
    -- o cliente ganha um novo prazo para pagar ou mandar o comprovante certo
    update public.events set hold_expires_at = now() + make_interval(mins => cfg.pix_hold_minutes)
    where order_id = o.id and status = 'hold';
    insert into public.order_status_history (order_id, from_status, to_status, changed_by, note)
    values (o.id, o.status, o.status, sid, 'Pagamento recusado na conferência: ' || btrim(p_note));
    insert into public.notifications (order_id, audience, template, payload)
    values (o.id, 'customer', 'payment_rejected', jsonb_build_object('code', o.code, 'reason', btrim(p_note)));
    return 'rejected';
  end if;

  if p.status not in ('under_review', 'pending', 'expired') then raise exception 'Este pagamento não está aguardando conferência'; end if;
  if tid !~ '^[A-Z0-9\-]{6,64}$' then raise exception 'Informe o identificador da transação que aparece no aplicativo do banco (ex.: E12345678202612041530abcdef123456)'; end if;
  select o2.code into used from public.payments p2 join public.orders o2 on o2.id = p2.order_id
  where p2.provider = 'pix_direto' and p2.provider_payment_id = tid;
  if used is not null then raise exception 'Esse identificador de transação já confirmou um pagamento do pedido %', used; end if;

  update public.payments set provider_payment_id = tid, reviewed_by = sid, reviewed_at = now(), review_note = nullif(btrim(coalesce(p_note, '')), '')
  where id = p.id;
  res := public.confirm_provider_payment('pix_direto', 'conferencia-' || p.id, tid, p.amount_cents,
                                         jsonb_build_object('status', 'conferido', 'by', sid, 'note', p_note));
  if res = 'amount_mismatch' then raise exception 'Valor diferente do pagamento'; end if;
  return res;
end $$;
revoke execute on function public.review_pix_payment(uuid, boolean, text, text) from public, anon;
grant execute on function public.review_pix_payment(uuid, boolean, text, text) to authenticated;

-- ------------------------------------------------------------------ página do pedido
create or replace function public.get_order_for_customer(order_code text, token text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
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
    'pixReady', cfg.pix_key is not null and cfg.pix_receiver_name is not null and cfg.pix_city is not null,
    'holdUntil', (select max(hold_expires_at) from public.events where order_id = o.id and status = 'hold'),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'detail', detail, 'amount', amount_cents, 'isAddon', parent_id is not null) order by sort), '[]')
              from public.order_items where order_id = o.id),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind,
                   'amount', amount_cents,
                   'status', case when status = 'pending' and expires_at < now() then 'expired'::public.payment_status else status end,
                   'provider', provider,
                   'pixCopyPaste', case when status = 'pending' and (expires_at is null or expires_at > now()) and o.status in ('awaiting_deposit', 'confirmed') then pix_copy_paste end,
                   'receiverName', pix_receiver_name,
                   'proofSent', proof_path is not null,
                   'reviewNote', case when status = 'rejected' then review_note end,
                   'expiresAt', expires_at, 'confirmedAt', confirmed_at) order by created_at), '[]')
                 from public.payments where order_id = o.id and (provider in ('manual', 'pix_direto') or provider_payment_id is not null)),
    'received', (select coalesce(sum(amount_cents), 0) from public.payments where order_id = o.id and status = 'confirmed'),
    'stage', (select stage from public.deliverables where order_id = o.id),
    'links', (select coalesce(jsonb_agg(jsonb_build_object('label', dl.label, 'url', dl.url) order by dl.created_at), '[]')
              from public.delivery_links dl join public.deliverables d on d.id = dl.deliverable_id
              where d.order_id = o.id and dl.visible_to_customer)
  );
end $$;

-- o "due" continua igual para quem já usava; o Pix em si sai de prepare_pix_payment
create or replace function public.get_order_payment_info(order_code text, token text)
returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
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
      'kind', due_kind, 'amount', due, 'deadline', deadline, 'auto', cfg.pix_auto,
      'pix', case when cfg.pix_key is null or cfg.pix_receiver_name is null or cfg.pix_city is null then null
                  else jsonb_build_object('key', cfg.pix_key, 'name', cfg.pix_receiver_name, 'city', cfg.pix_city,
                                          'txid', replace(o.code, '-', '')) end)
    end
  );
end $$;


-- ------------------------------------------------------------------ agendamento
-- Mesma função da 0015 sem a exigência de e-mail (era para o Mercado Pago) e com Pix na hora só com a chave cadastrada.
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

  -- Pix na hora: com valor fechado (deslocamento calculado) e horário livre, segura o horário agora.
  -- O pedido só vira "confirmado" quando o responsável confere o Pix no banco e confirma no Studio.
  if cfg.pix_auto and cfg.pix_key is not null and q ->> 'travelStatus' = 'ok' then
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

-- ------------------------------------------------------------------ pagamento registrado à mão (mesma função da 0010)
-- Agora convive com o Pix direto: um Pix gerado e não pago é substituído; um comprovante em conferência precisa ser resolvido antes.
create or replace function public.register_manual_payment(p_order_id uuid, p_kind public.payment_kind, p_amount_cents integer, p_note text)
returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_staff();
  pid uuid;
  o public.orders;
  received integer;
begin
  if not public.is_owner() then raise exception 'Só o responsável registra pagamento manual'; end if;
  if length(coalesce(p_note, '')) < 5 then raise exception 'Descreva o comprovante do pagamento'; end if;
  -- trava o pedido: dois cliques simultâneos esperam um pelo outro
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if o.status not in ('awaiting_deposit', 'confirmed', 'completed') then raise exception 'Este pedido não aceita pagamento agora'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'Valor inválido'; end if;
  select coalesce(sum(amount_cents), 0) into received from public.payments where order_id = o.id and status = 'confirmed';
  if p_amount_cents > o.total_cents - received then
    raise exception 'O valor passa do que falta pagar (faltam R$ %)', replace(to_char((o.total_cents - received) / 100.0, 'FM999999990.00'), '.', ',');
  end if;
  if p_kind = 'deposit' and exists (select 1 from public.payments where order_id = o.id and kind = 'deposit' and status = 'confirmed') then
    raise exception 'O sinal deste pedido já foi confirmado';
  end if;
  if exists (select 1 from public.payments where order_id = o.id and kind = p_kind and status = 'under_review') then
    raise exception 'Há um comprovante deste pagamento aguardando conferência: confirme ou recuse no próprio pagamento';
  end if;
  -- Pix gerado e ainda não pago: o registro manual substitui (a regra de uma cobrança pendente por tipo continua valendo)
  update public.payments set status = 'expired' where order_id = o.id and kind = p_kind and status = 'pending';
  insert into public.payments (order_id, kind, amount_cents, status, provider, provider_payment_id, manual_note, registered_by, confirmed_at)
  values (p_order_id, p_kind, p_amount_cents, 'pending', 'manual', gen_random_uuid()::text, p_note, sid, null)
  returning id into pid;
  perform public.confirm_provider_payment('manual', 'manual-' || pid, (select provider_payment_id from public.payments where id = pid),
    p_amount_cents, jsonb_build_object('note', p_note, 'by', sid));
  return pid;
end $$;

-- ------------------------------------------------------------------ permissões das funções novas
revoke execute on function public.proof_target(text, text, text) from public, anon, authenticated;
revoke execute on function public.register_payment_proof(text, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.proof_target(text, text, text) to service_role;
grant execute on function public.register_payment_proof(text, text, text, text, text, integer) to service_role;
revoke execute on function public.settings_pix_guard() from public, anon, authenticated;
-- auxiliares puras (sem dados): o site e o Studio podem usar para conferir uma chave antes de salvar
grant execute on function public.pix_key_normalize(text, text) to authenticated;
-- Pix pelo Mercado Pago fora do fluxo: a função interna dele deixa de ser chamável
revoke execute on function public.prepare_deposit_pix(text, text) from service_role;
