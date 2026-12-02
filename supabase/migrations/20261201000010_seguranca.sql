-- GK Mídias — revisão de segurança (02/12/2026). Só acrescenta.
--  * limite de tentativas por IP nas operações públicas (pedidos, autorizações, deslocamento);
--    o IP vira hash SHA-256 com sal: o endereço não fica guardado (LGPD);
--  * pagamento manual: sem valor acima do que falta, sem sinal confirmado duas vezes (clique duplo).

create table public.rate_limit_hits (
  bucket text not null,
  key_hash text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, key_hash, window_start)
);
alter table public.rate_limit_hits enable row level security; -- sem política: ninguém lê pela API
revoke all on public.rate_limit_hits from anon, authenticated;

-- IP de quem chamou a API (primeiro endereço do X-Forwarded-For que o Supabase repassa)
create or replace function public.request_ip() returns text
language sql stable as $$
  select coalesce(nullif(trim(split_part(coalesce(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1)), ''), 'sem-ip');
$$;

create or replace function public.hit_rate_limit(p_bucket text, p_key text, p_max integer, p_window_seconds integer)
returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  h text := encode(digest('gk-rl:' || p_bucket || ':' || coalesce(p_key, ''), 'sha256'), 'hex');
  n integer;
begin
  insert into public.rate_limit_hits (bucket, key_hash, window_start, hits) values (p_bucket, h, w, 1)
  on conflict (bucket, key_hash, window_start) do update set hits = public.rate_limit_hits.hits + 1
  returning hits into n;
  if n > p_max then
    raise exception 'Muitas tentativas em pouco tempo. Tente de novo mais tarde ou fale com a GK pelo WhatsApp.' using errcode = 'P0429';
  end if;
  if random() < 0.02 then delete from public.rate_limit_hits where window_start < now() - interval '2 days'; end if;
end $$;
revoke execute on function public.hit_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text, text, integer, integer) to service_role;

-- Só limita chamadas públicas vindas da API (o PostgREST conecta como "authenticator");
-- a equipe logada e as rotinas internas não passam por aqui.
create or replace function public.limit_public_inserts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if session_user = 'authenticator' and auth.uid() is null then
    if tg_table_name = 'orders' then
      perform public.hit_rate_limit('pedido-ip', public.request_ip(), 6, 3600);
    elsif tg_table_name = 'consent_records' then
      perform public.hit_rate_limit('autorizacao-ip', public.request_ip(), 10, 3600);
    end if;
  end if;
  return new;
end $$;
create trigger orders_rate_limit before insert on public.orders for each row execute function public.limit_public_inserts();
create trigger consent_rate_limit before insert on public.consent_records for each row execute function public.limit_public_inserts();

-- Pagamento manual com travas contra duplicidade e valor errado (mesma função da 0003 + validações)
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
  insert into public.payments (order_id, kind, amount_cents, status, provider, provider_payment_id, manual_note, registered_by, confirmed_at)
  values (p_order_id, p_kind, p_amount_cents, 'pending', 'manual', gen_random_uuid()::text, p_note, sid, null)
  returning id into pid;
  perform public.confirm_provider_payment('manual', 'manual-' || pid, (select provider_payment_id from public.payments where id = pid),
    p_amount_cents, jsonb_build_object('note', p_note, 'by', sid));
  return pid;
end $$;
