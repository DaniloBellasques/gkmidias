-- GK Mídias — linhas iniciais de configuração
-- Nenhum preço, distância ou dado comercial é inventado aqui.
-- Valores comerciais ficam nulos até o responsável preencher no GK Admin.

insert into public.settings (id, business_name) values (true, 'GK Mídias') on conflict do nothing;
insert into public.travel_settings (id) values (true) on conflict do nothing;

-- Termo de autorização: rascunho inativo. Só pode ser ativado após revisão jurídica (ver docs/PENDENCIAS.md).
insert into public.consent_terms (version, title, body_markdown, legal_reviewed, active)
values ('rascunho-1', 'Termo de autorização de uso de imagem',
'> RASCUNHO — este texto precisa ser revisado por um advogado antes de ser publicado.

1. **Finalidade operacional (obrigatória).** O responsável autoriza o registro fotográfico e em vídeo do(s) atleta(s) durante o evento, a edição das imagens e sua disponibilização no álbum do evento, para entrega ao contratante e venda individual quando o formato for avulso.
2. **Divulgação institucional (opcional e independente).** Se autorizada, as imagens poderão ser usadas nas redes sociais, site e portfólio da GK Mídias. Recusar esta opção não impede a entrega das fotos.
3. **Dados pessoais.** Os dados informados são usados somente para este registro e para contato sobre o serviço. O responsável pode solicitar acesso, correção ou exclusão pelos canais oficiais.
4. **Revogação.** A autorização de divulgação pode ser revogada a qualquer momento; imagens já publicadas serão retiradas em prazo razoável.', false, false)
on conflict (version) do nothing;

-- Impede ativar um termo que não foi revisado
create or replace function public.guard_consent_term() returns trigger
language plpgsql as $$
begin
  if new.active and not new.legal_reviewed then
    raise exception 'O termo precisa de revisão jurídica antes de ser ativado';
  end if;
  if new.active and new.published_at is null then new.published_at := now(); end if;
  return new;
end $$;
create trigger consent_terms_guard before insert or update on public.consent_terms for each row execute function public.guard_consent_term();
