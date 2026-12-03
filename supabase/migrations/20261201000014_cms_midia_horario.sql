-- GK Mídias — Gerenciar Site, gerenciador de fotos, logo, redes sociais e horário do jogo (02/12/2026). Só acrescenta.
-- Briefing "Finalização, integração e experiência do usuário":
--  * fotos com seção, título, descrição, status (rascunho / publicada / despublicada) e quem alterou;
--  * rascunhos e fotos despublicadas ficam num bucket PRIVADO ("privado"); só fotos publicadas ficam no público ("media");
--  * seção "Quem faz a GK" com duas fotos por pessoa e legenda individual;
--  * logo, redes sociais e imagens fixas da página inicial editáveis no Studio;
--  * preços e serviços: só o responsável altera (pedidos antigos guardam o valor da época em order_items);
--  * agendamento: o mesmo jogo não entra duas vezes e horário lotado é recusado no servidor.

-- ------------------------------------------------------------------ fotos
alter table public.media_assets
  add column title text check (length(title) <= 120),
  add column section text check (section in ('home', 'portfolio', 'galeria', 'equipe', 'logo', 'banner', 'servico')),
  add column storage_bucket text not null default 'media' check (storage_bucket in ('media', 'privado')),
  add column webp boolean not null default false,
  add column published_at timestamptz,
  add column updated_at timestamptz not null default now(),
  add column updated_by uuid references public.staff (id) on delete set null;
-- foto pública sempre no bucket público; o bucket privado nunca é servido ao site
alter table public.media_assets add constraint media_public_bucket check (not is_public or storage_bucket = 'media');
comment on column public.media_assets.storage_bucket is 'media = público (só fotos publicadas); privado = rascunhos e despublicadas, visto pelo Studio com URL assinada.';
comment on column public.media_assets.webp is 'Há versões WebP (<caminho>-<largura>.webp) além das JPEG.';

update public.media_assets m set section = case
    when exists (select 1 from public.hero_slides h where h.media_id = m.id) then 'home'
    when exists (select 1 from public.team_members t where t.photo_media_id = m.id) then 'equipe'
    when exists (select 1 from public.event_media e where e.media_id = m.id) then 'galeria'
    when m.in_portfolio then 'portfolio'
  end,
  published_at = case when m.is_public then m.created_at end;

create trigger media_assets_touch before update on public.media_assets for each row execute function public.touch_updated_at();
create index media_section_idx on public.media_assets (section, sort);

-- quem alterou: preenchido pelo banco, nunca pelo navegador
create or replace function public.stamp_staff() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_by := public.current_staff_id();
  return new;
end $$;
create trigger media_assets_staff before insert or update on public.media_assets for each row execute function public.stamp_staff();

-- ------------------------------------------------------------------ equipe: duas fotos por pessoa
alter table public.team_members
  add column photo_caption text check (length(photo_caption) <= 80),
  add column photo2_media_id uuid references public.media_assets (id) on delete set null,
  add column photo2_caption text check (length(photo2_caption) <= 80);

insert into public.media_assets (kind, storage_path, width, height, alt, is_public, section, published_at) values
  ('photo', '/fotos/kaique-camera.jpg', 1706, 2560, 'Kaique segurando uma câmera com lente teleobjetiva', true, 'equipe', now()),
  ('photo', '/fotos/ana-clara-gimbal.jpg', 1707, 2560, 'Ana Clara gravando com o celular no estabilizador', true, 'equipe', now())
on conflict (storage_path) do nothing;
update public.team_members set photo2_media_id = (select id from public.media_assets where storage_path = '/fotos/kaique-camera.jpg'), photo2_caption = 'Em ação'
  where name = 'Kaique' and photo2_media_id is null;
update public.team_members set photo2_media_id = (select id from public.media_assets where storage_path = '/fotos/ana-clara-gimbal.jpg'), photo2_caption = 'Em ação'
  where name = 'Ana Clara' and photo2_media_id is null;

-- ------------------------------------------------------------------ textos: chaves que o site usa
alter table public.site_texts drop constraint site_texts_key_check;
alter table public.site_texts add constraint site_texts_key_check check (key in (
  'hero_title', 'hero_subtitle', 'portfolio_title', 'services_title', 'services_intro', 'how_title', 'how_intro',
  'team_title', 'team_intro', 'team_quote_author', 'closing_title', 'closing_subtitle', 'footer_tagline'));

-- ------------------------------------------------------------------ imagens fixas da página inicial
create table public.site_images (
  key text primary key check (key in ('servicos_retrato', 'fechamento')),
  media_id uuid references public.media_assets (id) on delete set null,
  updated_at timestamptz not null default now()
);
create trigger site_images_touch before update on public.site_images for each row execute function public.touch_updated_at();
alter table public.site_images enable row level security;
revoke all on public.site_images from anon, authenticated;
grant select on public.site_images to anon, authenticated;
grant insert, update, delete on public.site_images to authenticated;
create policy public_read on public.site_images for select to anon, authenticated using (true);
create policy staff_write on public.site_images for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- foto de cada serviço (página inicial)
alter table public.catalog_items add column image_media_id uuid references public.media_assets (id) on delete set null;

-- ------------------------------------------------------------------ logo e redes sociais
alter table public.settings
  add column logo_path text check (logo_path is null or logo_path ~ '^logos/[A-Za-z0-9/_.-]+\.(png|webp)$'),
  add column tiktok text check (tiktok is null or tiktok ~ '^[A-Za-z0-9._]{1,30}$'),
  add column youtube_url text check (youtube_url is null or youtube_url ~ '^https://(www\.)?youtube\.com/'),
  add column facebook_url text check (facebook_url is null or facebook_url ~ '^https://(www\.)?facebook\.com/');

create or replace function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('businessName', business_name, 'whatsapp', whatsapp, 'instagram', instagram,
                            'email', email, 'banlekUrl', banlek_url, 'minLeadDays', min_lead_days,
                            'cancelRefundHours', cancel_refund_hours, 'legalName', legal_name,
                            'legalDocument', legal_document, 'termsVersion', terms_version,
                            'depositPercent', 30, 'logoPath', logo_path, 'tiktok', tiktok,
                            'youtubeUrl', youtube_url, 'facebookUrl', facebook_url,
                            'defaultEventMinutes', default_event_minutes)
  from public.settings where id;
$$;

-- ------------------------------------------------------------------ preços: só o responsável
drop policy staff_all on public.catalog_items;
create policy staff_read on public.catalog_items for select to authenticated using (public.is_staff());
create policy owner_write on public.catalog_items for all to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy staff_all on public.item_addons;
create policy staff_read on public.item_addons for select to authenticated using (public.is_staff());
create policy owner_write on public.item_addons for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- ------------------------------------------------------------------ Storage: rascunhos e despublicadas
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('privado', 'privado', false, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "privado: equipe lê" on storage.objects for select to authenticated
  using (bucket_id = 'privado' and public.is_staff());
create policy "privado: equipe envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'privado' and public.is_staff());
create policy "privado: equipe altera" on storage.objects for update to authenticated
  using (bucket_id = 'privado' and public.is_staff()) with check (bucket_id in ('privado', 'media') and public.is_staff());
create policy "privado: equipe remove" on storage.objects for delete to authenticated
  using (bucket_id = 'privado' and public.is_staff());
-- mover de "media" para "privado" (despublicar) também é uma alteração
drop policy "media: equipe altera" on storage.objects;
create policy "media: equipe altera" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_staff()) with check (bucket_id in ('media', 'privado') and public.is_staff());

-- ------------------------------------------------------------------ registro de alterações
create trigger audit_media_assets after insert or update or delete on public.media_assets for each row execute function public.audit();
create trigger audit_team_members after insert or update or delete on public.team_members for each row execute function public.audit();
create trigger audit_settings after update on public.settings for each row execute function public.audit();
create trigger audit_availability after insert or update or delete on public.availability_blocks for each row execute function public.audit();

-- ------------------------------------------------------------------ pedidos novos aparecem no Studio na hora (Realtime)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.orders';
  end if;
end $$;

-- ------------------------------------------------------------------ agendamento: horário
-- Mesma função da 0009 + duas travas no servidor:
--  * o mesmo jogo (WhatsApp, data e horário) não entra duas vezes enquanto o primeiro está aberto;
--  * se o período da cobertura (horário do jogo + duração das partidas) já ocupa toda a equipe, recusa.
create or replace function public.create_booking_request(payload jsonb)
returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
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
  capacity integer;
  slot tstzrange;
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
  if coalesce(g ->> 'startTime', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'Horário inválido'; end if;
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

  -- o mesmo jogo não entra duas vezes (clique duplo, voltar e reenviar)
  if exists (select 1 from public.orders o join public.customers cu on cu.id = o.customer_id
             where cu.whatsapp = phone and o.event_date = ev_date and o.start_time = (g ->> 'startTime')::time
               and o.status in ('requested', 'awaiting_deposit', 'confirmed')) then
    raise exception 'Você já enviou uma solicitação para esse jogo. Acompanhe pelo link do pedido ou fale com a GK.';
  end if;

  -- horário lotado: o período da cobertura já ocupa toda a equipe ativa
  select count(*) into capacity from public.staff where active;
  slot := tstzrange((ev_date + (g ->> 'startTime')::time)::timestamp at time zone public.gk_tz(),
                    (ev_date + (g ->> 'startTime')::time)::timestamp at time zone public.gk_tz() + make_interval(mins => duration));
  if capacity > 0 and (select count(*) from public.events e where e.status in ('hold', 'confirmed') and e.period && slot) >= capacity then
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

-- funções novas desta migração: nenhuma é chamável pela API
revoke execute on function public.stamp_staff() from public, anon, authenticated;
