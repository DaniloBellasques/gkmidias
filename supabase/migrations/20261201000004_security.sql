-- GK Mídias — RLS e permissões
-- Regra: visitante (anon) NÃO lê nenhuma tabela administrativa.
-- Visitante só lê vitrine pública e executa funções específicas.

do $$
declare t text;
begin
  foreach t in array array[
    'staff','settings','travel_settings','travel_exceptions','travel_quotes','catalog_items','item_addons','sports',
    'customers','athletes','customer_athletes','orders','order_items','order_athletes','order_status_history',
    'events','event_staff','availability_blocks','payments','payment_events','deliverables','deliverable_stage_history',
    'delivery_links','media_assets','hero_slides','consent_terms','consent_records','consent_athletes','notifications','audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    -- equipe: acesso completo de leitura/escrita via RLS
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('create policy staff_all on public.%I for all to authenticated using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

-- Tabelas sensíveis: escrita direta proibida até para a equipe (só via funções)
revoke insert, update, delete on public.payments, public.payment_events, public.audit_log, public.consent_records, public.consent_athletes from authenticated;
-- Só o responsável altera configurações comerciais e a equipe
drop policy staff_all on public.travel_settings;
create policy staff_read on public.travel_settings for select to authenticated using (public.is_staff());
create policy owner_write on public.travel_settings for update to authenticated using (public.is_owner()) with check (public.is_owner());
drop policy staff_all on public.staff;
create policy staff_read on public.staff for select to authenticated using (public.is_staff());
create policy owner_write on public.staff for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Vitrine pública (somente leitura e somente o que está marcado como público)
grant select on public.catalog_items, public.item_addons, public.sports, public.media_assets, public.hero_slides, public.consent_terms to anon;

create policy public_read on public.catalog_items for select to anon, authenticated using (active and is_public);
create policy public_read on public.item_addons for select to anon, authenticated using (
  exists (select 1 from public.catalog_items c where c.id = item_id and c.active and c.is_public)
);
create policy public_read on public.sports for select to anon, authenticated using (active);
create policy public_read on public.media_assets for select to anon, authenticated using (is_public);
create policy public_read on public.hero_slides for select to anon, authenticated using (
  active and exists (select 1 from public.media_assets m where m.id = media_id and m.is_public)
);
create policy public_read on public.consent_terms for select to anon, authenticated using (active);

-- Contato público (sem expor colunas internas)
create or replace function public.get_public_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('businessName', business_name, 'whatsapp', whatsapp, 'instagram', instagram,
                            'email', email, 'banlekUrl', banlek_url, 'minLeadDays', min_lead_days)
  from public.settings where id;
$$;

-- Funções: por padrão ninguém executa; liberamos uma a uma
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.get_public_settings(),
  public.get_availability(date, date),
  public.compute_quote(jsonb, uuid, integer),
  public.create_booking_request(jsonb),
  public.get_order_for_customer(text, text),
  public.sign_consent(jsonb, text)
to anon, authenticated;

-- compute_quote público não aceita desconto: força 0 via wrapper de segurança
create or replace function public.quote_preview(cart jsonb, travel_quote_id uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$ select public.compute_quote(cart, travel_quote_id, 0) $$;
revoke execute on function public.compute_quote(jsonb, uuid, integer) from anon, authenticated;
grant execute on function public.quote_preview(jsonb, uuid) to anon, authenticated;

-- Auxiliares usados nas políticas
grant execute on function public.is_staff(), public.is_owner(), public.current_staff_id() to anon, authenticated;

-- Operações da equipe (cada uma valida require_staff / is_owner internamente)
grant execute on function
  public.approve_order_date(uuid, uuid[]),
  public.reprice_order(uuid, integer, text, uuid),
  public.move_production_stage(uuid, public.production_stage, text),
  public.register_manual_payment(uuid, public.payment_kind, integer, text),
  public.expire_holds(),
  public.split_deposit(integer)
to authenticated;

-- Webhook e cotação de rota: somente service_role (Edge Functions)
grant execute on function public.confirm_provider_payment(text, text, text, integer, jsonb) to service_role;
grant all on public.travel_quotes, public.payments, public.payment_events, public.notifications to service_role;
