# Manual de instalação

## O que precisa estar instalado

- Node.js 22 ou mais novo
- pnpm 10 (`corepack enable` ativa a versão indicada no `package.json`)
- Para os testes do banco: PostgreSQL 16 (`initdb`, `pg_ctl` e `psql` no PATH)
- Para os testes de navegador: Python 3 com `playwright` (`pip install playwright && playwright install chromium`)
- Para gerar as versões das fotos: Python 3 com Pillow 11 ou mais novo (com suporte a AVIF)

## Primeira vez

```bash
pnpm install
cp apps/site/.env.example apps/site/.env
cp apps/admin/.env.example apps/admin/.env
```

Preencha os dois `.env` com:

| Variável | Valor |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://dqortshtztaikzrwrlel.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | chave **anon** do projeto (Supabase → Project Settings → API Keys → Legacy API keys) |
| `VITE_SITE_URL` | `https://gk-midias.netlify.app` |

Só chaves públicas vão nesses arquivos. Os `.env` estão no `.gitignore` e não sobem para o GitHub. A chave `service_role` nunca entra no site nem no Studio.

## Rodar

```bash
pnpm dev:site     # o endereço aparece no terminal (normalmente http://localhost:5173)
pnpm dev:admin    # GK Studio, na porta seguinte livre
```

Sem `.env`, o site abre normalmente com o conteúdo embutido (fotos, textos, equipe), e o agendamento avisa que não está conectado.

## Build de produção

```bash
pnpm --filter @gk/site build     # gera apps/site/dist, com as páginas pré-renderizadas
pnpm --filter @gk/admin build    # gera apps/admin/dist
```

O build do site lê os eventos publicados no Supabase para gerar as páginas de compartilhamento. Se o Supabase estiver configurado e não responder, o build falha de propósito: o Netlify mantém a versão anterior no ar em vez de publicar um site sem eventos.

## Fotos

As fotos do site ficam em `apps/site/public/fotos`. Para trocar ou acrescentar uma:

```bash
python3 apps/site/scripts/fotos.py --importar /caminho/da/foto.jpg nome-da-foto
python3 apps/site/scripts/fotos.py
```

O script remove os metadados (inclusive GPS), gera versões AVIF e WebP nas larguras 640, 960, 1280, 1920 e 2560 (só até a largura original: nunca amplia) e avisa quais fotos estão abaixo de 1280 px. Depois, ajuste `apps/site/src/lib/fotos.json` se a foto for nova.

O caminho normal, porém, é pelo GK Studio → Gerenciar Site: lá o Kaique e a Ana Clara enviam, publicam, trocam e apagam as fotos da abertura, dos banners, do portfólio, das galerias, da equipe e dos serviços, e a logo, sem mexer no código. O Studio já remove os metadados e gera as versões em JPEG e WebP antes de enviar.

## Testes

```bash
pnpm test                  # preços e Pix
pnpm db:test               # banco (Postgres 16 local)
bash tests/e2e/rodar.sh    # site e Studio no navegador, roteiros A a F
```

Resultados em [TESTES.md](TESTES.md); roteiros em `tests/e2e/LEIA-ME.md`.
