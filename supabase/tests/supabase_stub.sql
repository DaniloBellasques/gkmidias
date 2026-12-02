-- Como no Supabase: extensões ficam no esquema "extensions" (pgcrypto já vem instalada lá)
create schema extensions;
create extension pgcrypto schema extensions;
grant usage on schema extensions to public;

-- Simula o mínimo do Supabase para testar as migrações num Postgres comum.
-- NÃO aplicar em produção (o Supabase já fornece tudo isto).
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;

create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Privilégios padrão do Supabase: tudo liberado para os três papéis.
-- As migrações precisam revogar o que não deve ser público.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- Storage (mínimo): buckets e objetos com RLS ligada, como no Supabase
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
  name text not null, owner uuid default auth.uid(), metadata jsonb, unique (bucket_id, name)
);
alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;

-- papel usado pelo PostgREST do Supabase para atender o site (session_user das requisições da API)
create role authenticator noinherit login;
grant anon, authenticated, service_role to authenticator;
