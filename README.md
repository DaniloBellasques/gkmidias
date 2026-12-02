# GK Mídias — site + GK Studio

Monorepo com o site público, o painel da equipe (GK Studio) e o banco compartilhado (Supabase).

```
apps/site        site público (React + Vite): início, /agendar, /eventos, /autorizacao, /pedido/:codigo, páginas legais
apps/admin       GK Studio (React + Vite): pedidos, Pix, cancelamento, conteúdo do site, eventos, fotos, configurações
packages/core    regras de negócio em TypeScript: preço, partidas, deslocamento, sinal 30/70, Pix, validações
supabase/
  migrations/    banco completo, em ordem (0001 a 0013): tabelas, RLS, funções, conteúdo inicial
  functions/     Edge Functions: travel-quote, site-rebuild, notify (payment-* sem uso)
  tests/         testes do banco (Postgres 16 local)
tests/e2e/       contratação completa, do site ao Studio, contra o banco migrado
docs/            manuais, relatórios e pendências
```

## Documentação

| Documento | Para quê |
| --- | --- |
| [docs/INSTALACAO.md](docs/INSTALACAO.md) | Rodar o projeto no computador e repetir os testes |
| [docs/PUBLICACAO-NETLIFY.md](docs/PUBLICACAO-NETLIFY.md) | Publicar site e Studio no Netlify, passo a passo, e voltar atrás |
| [docs/AUTOMACOES.md](docs/AUTOMACOES.md) | Cada automação: onde está, o que faz, como testar |
| [docs/SEGURANCA.md](docs/SEGURANCA.md) | Relatório da revisão de segurança e LGPD |
| [docs/TESTES.md](docs/TESTES.md) | Relatório de testes com os resultados medidos |
| [docs/MIGRACAO-E-ROLLBACK.md](docs/MIGRACAO-E-ROLLBACK.md) | Banco novo, banco antigo, backup e como desfazer |
| [docs/PENDENCIAS.md](docs/PENDENCIAS.md) | O que depende do Kaique ou do Danilo |

## Regras que o sistema garante

- **Preço calculado no servidor.** O navegador nunca envia valores; `create_booking_request` recalcula tudo a partir do catálogo.
- **Partidas multiplicam preço e duração** (1 a 10 por pedido).
- **Sinal de 30% e saldo de 70%.** Sinal + saldo = total, sempre.
- **Deslocamento real ou nenhum.** Sem chave de rotas, o orçamento mostra "a calcular". Nenhuma distância é inventada.
- **Data só trava com o sinal confirmado.** Sem sinal confirmado duas vezes, sem pagamento acima do total.
- **Conflito de agenda impossível por pessoa** (restrição no banco).
- **Visitante não lê nenhuma tabela administrativa.** Chave Pix nunca exposta fora do link do pedido.
- **Cancelamento:** cliente até 24 h antes recebe o sinal de volta; depois disso, fica com a GK. A GK cancelando, sempre devolve.
- **Termo de imagem não pode ser ativado sem revisão jurídica.**

## Rodar localmente

```bash
pnpm install
pnpm test        # motor de preços e Pix (27 testes)
pnpm db:test     # banco num Postgres 16 local (19 blocos)
cp apps/site/.env.example apps/site/.env    # chaves PÚBLICAS do Supabase
cp apps/admin/.env.example apps/admin/.env
pnpm dev:site
pnpm dev:admin
```

Detalhes em [docs/INSTALACAO.md](docs/INSTALACAO.md).

> No Supabase, toda função nova nasce executável pelo público. A migração 0012 muda esse padrão no projeto; em migrações futuras, libere com `grant execute` só o necessário.
