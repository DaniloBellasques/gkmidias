# GK Mídias — site comercial + GK Admin

Monorepo com o site público, o painel da equipe e o banco compartilhado (Supabase).

```
apps/site        site público (React + Vite): home, /agendar, /autorizacao, /pedido/:codigo
apps/admin       GK Admin (React + Vite) — login da equipe pronto; módulos na Fase 4
packages/core    regras de negócio em TypeScript: preço, deslocamento, sinal 30/70, status, validações
supabase/
  migrations/    banco completo: tabelas, RLS, funções de negócio, configuração inicial
  functions/     Edge Functions: travel-quote, payment-create, payment-webhook, notify
  tests/         testes do banco (Postgres local)
docs/            pendências e decisões
```

## Regras que o sistema garante

- **Preço calculado no servidor.** O navegador nunca envia valores; a função `create_booking_request` recalcula tudo a partir do catálogo.
- **Sinal de 30% e saldo de 70%.** Arredondado ao centavo; sinal + saldo = total, sempre.
- **Deslocamento real ou nenhum.** Sem chave de rotas ou sem endereço encontrado, o orçamento mostra "a calcular". Nenhuma distância é inventada.
- **Data só trava com sinal confirmado pelo provedor.** A aprovação da GK cria uma reserva provisória que expira junto com o link do Pix.
- **Conflito de agenda impossível por pessoa.** Restrição no banco (`exclude using gist`), não só no código.
- **Webhook idempotente.** O mesmo aviso duas vezes não confirma duas vezes; o valor é conferido.
- **Visitante não lê nenhuma tabela administrativa.** Testado em `supabase/tests/tests.sql`.
- **Entrega só com saldo quitado.**
- **Termo de imagem não pode ser ativado sem revisão jurídica.**

## Rodar localmente

```bash
pnpm install
pnpm test              # testes do motor de preços (23)
pnpm db:test           # testes do banco num Postgres 16 local (11 blocos)
cp apps/site/.env.example apps/site/.env.local   # preencha com as chaves PÚBLICAS do Supabase
pnpm dev:site
pnpm dev:admin
```

Para ver o layout antes de ter fotos: `VITE_PREVIEW_FRAMES=true pnpm dev:site` mostra molduras rotuladas onde cada foto real vai entrar. Isso só funciona em desenvolvimento.

## Publicar

1. **Supabase:** crie o projeto (ou use o existente) e aplique as migrações:
   `supabase link --project-ref <ref>` e depois `supabase db push`.
2. **Storage:** a migração `20261201000007_media_storage.sql` cria o bucket público `media` (só imagens, até 15 MB) e libera o envio apenas para a equipe.
3. **Equipe:** crie os usuários em Authentication e cadastre cada um na tabela `staff` (o Kaique com `role = 'owner'`).
4. **Edge Functions:** `supabase functions deploy travel-quote payment-create notify site-rebuild` e `supabase functions deploy payment-webhook --no-verify-jwt` (o Mercado Pago não envia JWT; a função valida a assinatura).
5. **Segredos** (`supabase secrets set ...`):

| Variável | Para quê |
| --- | --- |
| `ORS_API_KEY` | OpenRouteService (geocodificação + rota) |
| `MERCADOPAGO_ACCESS_TOKEN` | Criar e consultar cobranças Pix |
| `MERCADOPAGO_WEBHOOK_SECRET` | Validar a assinatura `x-signature` do webhook |
| `MERCADOPAGO_WEBHOOK_URL` | URL pública da função `payment-webhook` |
| `NOTIFY_CRON_SECRET` | Protege a função `notify` |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` | WhatsApp Business Platform (opcional) |
| `WA_TPL_*` | Nome de cada mensagem-modelo aprovada na Meta |
| `ALLOWED_ORIGIN` | Domínio do site (CORS) |
| `VERCEL_DEPLOY_HOOK_URL` | Deploy Hook do projeto do site na Vercel (botão "Atualizar prévias do site" no Admin) |

6. **Agendamentos do banco:** com Supabase Cron, chame `select public.expire_holds()` a cada 15 minutos e a função `notify` a cada minuto.
7. **Vercel:** dois projetos, um apontando para `apps/site` e outro para `apps/admin`, com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`. No site e no Admin, defina também `VITE_SITE_URL` (endereço final, ex.: `https://gkmidias.com.br`): sem ela as prévias de compartilhamento e o `sitemap.xml` ficam incompletos.
8. **Páginas para Google e WhatsApp:** o build do site roda `scripts/prerender.mjs`, que lê os eventos, equipes e campeonatos **publicados** e gera um HTML próprio para cada um (título, descrição, imagem de prévia, dados estruturados), além de `sitemap.xml` e `robots.txt`. Como isso acontece no build, crie um *Deploy Hook* no projeto do site na Vercel (Settings → Git → Deploy Hooks), guarde a URL no segredo `VERCEL_DEPLOY_HOOK_URL` do Supabase e use o botão **Atualizar prévias do site** no GK Admin depois de publicar ou editar eventos — o site é reconstruído em cerca de um minuto. Enquanto não reconstrói, a página do evento já funciona normalmente; só a prévia de compartilhamento fica com a imagem padrão.

> Atenção: no Supabase, toda função nova nasce executável pelo público. Em migrações futuras, sempre `revoke execute ... from anon, authenticated` e libere só o necessário (veja `20261201000004_security.sql`).

## Pagamento por Pix direto

O cliente paga o sinal (30%) e o saldo (70%, no dia do jogo) com o Pix copia e cola da página do pedido, gerado no navegador com a chave da GK, o valor e o código do pedido (`packages/core/src/pix.ts`). A chave fica em GK Admin → Configurações e só é enviada a quem tem o link do pedido. A GK confere o extrato e confirma em GK Admin → Pedidos. As funções `payment-create` e `payment-webhook` (Mercado Pago) continuam no projeto, sem uso.

## Páginas legais

`/termos`, `/pagamentos`, `/privacidade` e `/cookies`, com aviso de cookies e aceite obrigatório no agendamento (a versão aceita fica no pedido). O site não usa cookies de rastreamento.

## GK Admin: eventos e fotos

- **Eventos:** criar, editar, publicar, tirar do ar e excluir. O endereço da página é sugerido a partir do título e da data.
- **Equipes e campeonatos:** cadastro próprio ou rápido, direto na tela do evento.
- **Fotos:** envio em lote. O navegador reduz cada foto para no máximo 2400 px (JPEG 85%, sem dados de GPS) antes de enviar. Fotos enviadas sem a confirmação de autorização de imagem ficam ocultas. Na galeria dá para escolher a capa, reordenar, ocultar e remover.
- Teste das telas com Supabase simulado: `apps/admin/tests/painel_simulado.py` (instruções no topo do arquivo).

## O que ainda não foi executado de verdade

- As Edge Functions foram escritas conforme a documentação oficial (Mercado Pago, OpenRouteService, Meta), mas **não rodaram contra os serviços reais**: faltam as contas e as chaves.
- O banco foi testado num Postgres 16 com uma simulação mínima do Supabase (`supabase/tests/supabase_stub.sql`), não num projeto Supabase.
- O GK Admin (eventos, equipes, campeonatos e envio de fotos) foi testado de ponta a ponta contra um Supabase **simulado** no navegador; o login por link mágico e o envio real ao Storage só serão confirmados com o projeto Supabase criado. A função `site-rebuild` também não rodou contra a Vercel.
