-- GK Mídias — envio de fotos pelo GK Admin (Etapa 6)
-- Só acrescenta. Cria (ou ajusta) o bucket público "media" e libera escrita apenas para a equipe.
-- O bucket é público para leitura por URL; a listagem e qualquer alteração exigem cadastro na equipe.
-- Fotos com is_public = false não aparecem em nenhuma consulta do site, mas o arquivo continua
-- acessível para quem tiver a URL exata (caminho com identificador aleatório). Não enviar ao bucket
-- nada que não possa, em último caso, ser visto por URL.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 15728640, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "media: equipe lista" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_staff());
create policy "media: equipe envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_staff());
create policy "media: equipe altera" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_staff()) with check (bucket_id = 'media' and public.is_staff());
create policy "media: equipe remove" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_staff());
