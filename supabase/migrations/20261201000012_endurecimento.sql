-- GK Mídias — ajustes apontados pelo verificador de segurança do Supabase (02/12/2026). Só acrescenta.
--  * funções de gatilho e auxiliares internas deixam de ser chamáveis pela API;
--  * caminho de busca fixo nas funções que ainda não tinham;
--  * funções criadas no futuro nascem sem permissão pública (cada migração libera o que precisa).

revoke execute on function public.limit_public_inserts(), public.guard_consent_term(), public.request_ip()
  from public, anon, authenticated;

alter function public.touch_updated_at() set search_path = public;
alter function public.gk_tz() set search_path = public;
alter function public.line_amount(public.catalog_items, integer, integer, numeric) set search_path = public;
alter function public.order_period(public.orders) set search_path = public;
alter function public.sync_event_staff_period() set search_path = public;
alter function public.split_deposit(integer) set search_path = public;
alter function public.guard_consent_term() set search_path = public;
alter function public.stamp_published_at() set search_path = public;
alter function public.request_ip() set search_path = public;

alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
