# Manual de publicação (Netlify + Supabase)

Endereços que continuam os mesmos:

- Site: https://gkmidias.netlify.app
- GK Studio: https://gkmidiastudio.netlify.app

**Nada foi publicado.** As versões que estão no ar hoje continuam intactas até a aprovação final. Os passos abaixo trocam a versão no ar e só devem ser feitos depois dessa aprovação.

## 1. Supabase (já feito em 02/12/2026)

- Projeto **GK-MIDIAS-PROD**, região **São Paulo (sa-east-1)**, plano gratuito, ref `dqortshtztaikzrwrlel`.
- Migrações 0001 a 0015 aplicadas, na ordem, iguais aos arquivos de `supabase/migrations`.
- Storage: bucket `media` (público) e `privado` (rascunhos). Realtime ligado na tabela de pedidos.
- Edge Functions publicadas: `travel-quote` e `site-rebuild` (as duas exigem JWT).
- RLS ligado em todas as tabelas do esquema `public`.
- O banco antigo (`gkmidias`, ref `wzvfpcasoxovlzkhqrhw`) não foi alterado.

## 2. Supabase: o que falta, pelo painel

1. **Authentication → Sign In / Providers → Email:** desligar "Allow new users to sign up". Só a equipe entra, por convite.
2. **Authentication → URL Configuration:**
   - Site URL: `https://gkmidiastudio.netlify.app`
   - Redirect URLs: `https://gkmidiastudio.netlify.app/**` (e `http://localhost:*/**` se for testar no computador)
3. **Authentication → Users → Invite user:** convidar o e-mail do Kaique e o da Ana Clara. O acesso é por link mágico enviado ao e-mail.
4. **Cadastrar a equipe** (SQL Editor), trocando os e-mails:
   ```sql
   insert into public.staff (user_id, name, role)
   select id, 'Kaique', 'owner' from auth.users where email = 'EMAIL_DO_KAIQUE';
   insert into public.staff (user_id, name, role)
   select id, 'Ana Clara', 'operator' from auth.users where email = 'EMAIL_DA_ANA_CLARA';
   ```
   Só o `owner` altera configurações, preços, Pix, textos e equipe, registra pagamento e cancela pedidos.
5. **Edge Functions → Secrets:**

   | Segredo | Valor |
   | --- | --- |
   | `ALLOWED_ORIGIN` | `https://gkmidias.netlify.app,https://gkmidiastudio.netlify.app` |
   | `ORS_API_KEY` | chave gratuita do OpenRouteService (sem ela, o deslocamento fica "a calcular") |
   | `SITE_BUILD_HOOK_URL` | Build Hook do site no Netlify (passo 3.4) |
   | `MERCADOPAGO_ACCESS_TOKEN` | Pix automático do sinal (ver PAGAMENTOS-PIX.md) |
   | `MERCADOPAGO_WEBHOOK_SECRET` | assinatura secreta do webhook do Mercado Pago |

   `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY` já existem nas Edge Functions; não copie a `service_role` para nenhum outro lugar.
6. **Cron:** a migração 0015 agenda `select public.expire_holds();` a cada 5 minutos (tarefa `gk-expire-holds` em Integrations → Cron). Além disso, reserva vencida já não ocupa a agenda.
6.1. **Edge Functions publicadas:** `travel-quote`, `site-rebuild`, `payment-pix` (com verificação de JWT) e `payment-webhook` (**sem** verificação de JWT, porque quem chama é o Mercado Pago; a função confere a assinatura do aviso).
7. **GK Studio → Configurações**, já logado como Kaique: chave Pix, nome e cidade do recebedor, e-mail de atendimento e, se houver, CNPJ. Até lá, a página do pedido mostra o valor, mas não gera o Pix.

## 3. Netlify

Os dois sites já existem no Netlify. Em cada um, **Site configuration → Build & deploy**:

### 3.1 Site (`gkmidias`)

| Campo | Valor |
| --- | --- |
| Base directory | `apps/site` |
| Package directory | `apps/site` |
| Build command | (vem do `apps/site/netlify.toml`) `pnpm --filter @gk/site build` |
| Publish directory | `dist` |

Variáveis (Environment variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. O `VITE_SITE_URL` já está no `netlify.toml`.

### 3.2 GK Studio (`gkmidiastudio`)

| Campo | Valor |
| --- | --- |
| Base directory | `apps/admin` |
| Package directory | `apps/admin` |
| Build command | `pnpm --filter @gk/admin build` |
| Publish directory | `dist` |

Mesmas duas variáveis.

### 3.3 Como subir

- **Com GitHub (recomendado):** ligar cada site ao repositório. Cada envio para a branch principal publica sozinho. Antes de ligar, confira que nenhum `.env` está no repositório (`git ls-files | grep .env` deve listar só os `.env.example`).
- **Sem GitHub:** rodar o build no computador e arrastar a pasta `dist` em **Deploys → Deploy manually**. Nesse caso o botão "Atualizar prévias do site" do Studio não funciona, porque o Netlify não tem como reconstruir sozinho.

Para testar antes de trocar a versão no ar: em **Deploys**, use **Deploy Preview** (pelo GitHub, cada pull request gera um endereço de teste) ou publique manualmente com "Deploy to a draft URL" (Netlify CLI: `netlify deploy --dir=dist`, sem `--prod`).

### 3.4 Build Hook

Site → **Site configuration → Build & deploy → Build hooks → Add build hook** (nome: "GK Studio", branch principal). Copie a URL para o segredo `SITE_BUILD_HOOK_URL` do Supabase. O botão **Atualizar prévias do site** do Studio passa a reconstruir o site em cerca de 2 minutos.

## 4. Conferência depois de publicar

1. Abrir o site no celular e no computador; navegar por início, eventos, agendar e páginas legais.
2. Fazer um pedido de teste com um WhatsApp seu, ver o pedido no Studio, **cancelar pela GK** com o motivo "teste de publicação". Não registrar pagamento de teste.
3. No Studio, trocar uma foto da abertura e conferir no site.
4. Rodar o PageSpeed Insights (https://pagespeed.web.dev) no endereço publicado.

## 5. Voltar atrás

- **Netlify:** Deploys → escolher o deploy anterior → **Publish deploy**. A volta é imediata, para cada site separadamente.
- **Banco:** ver [MIGRACAO-E-ROLLBACK.md](MIGRACAO-E-ROLLBACK.md). Voltar o site para a versão anterior faz ele usar de novo o banco antigo, que continua intacto.
