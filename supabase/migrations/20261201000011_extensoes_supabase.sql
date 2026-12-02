-- GK Mídias — compatibilidade com o Supabase real (02/12/2026). Só acrescenta.
-- No Supabase a pgcrypto (digest, gen_random_bytes) fica no esquema "extensions". As funções abaixo
-- têm o caminho de busca travado em "public" por segurança; sem isto, falhariam na primeira chamada
-- (pedido, link do pedido, Pix, limite de tentativas). O caminho continua fechado: só public e extensions.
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
