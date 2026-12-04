# Relatório de segurança e LGPD

Revisão de 02/12/2026, feita no código e no projeto Supabase GK-MIDIAS-PROD (sa-east-1). Cada item diz o que foi conferido e como.

## Resumo

| Tema | Situação |
| --- | --- |
| RLS | Ligado em todas as tabelas do esquema `public` (consulta ao catálogo do banco: nenhuma tabela sem RLS) |
| Menor privilégio | Visitante lê só vitrine pública e chama 7 funções de negócio; equipe só pelo RLS; responsável é o único que mexe em dinheiro, Pix, textos e equipe |
| Chave `service_role` | Só dentro das Edge Functions. Não aparece em nenhum arquivo do site, do Studio nem dos builds (busca no código e em `dist`) |
| `.env` no GitHub | Só `.env.example` está no repositório; `.env` está no `.gitignore` |
| Cobrança em dobro | Pedido travado durante o registro; sinal não é confirmado duas vezes; valor nunca passa do total |
| Idempotência | Cada aviso de pagamento é gravado uma vez (`payment_events`, chave única); repetido, é ignorado |
| Assinatura de webhook | `payment-webhook` confere HMAC-SHA256 com comparação em tempo constante (função desativada, responde 410; Mercado Pago sem uso) |
| Limite de tentativas | Pedidos 6/h, autorizações 10/h e deslocamento 30/h por IP |
| XSS | Nenhum `innerHTML`/`dangerouslySetInnerHTML`; React escapa tudo; CSP sem `unsafe-inline` em scripts |
| Arquivos | Buckets `media` (público, só fotos publicadas) e `privado` (rascunhos e despublicadas, lido só pela equipe com URL assinada); os dois aceitam só JPEG, PNG e WebP até 15 MB; só a equipe envia, move ou apaga. Metadados das fotos (inclusive localização) removidos antes do envio |
| Cabeçalhos | CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy`, `Referrer-Policy` nos dois sites |
| Logs | `audit_log` registra alterações em pedidos, pagamentos, catálogo, deslocamento, agenda, eventos públicos e reemissão de link |
| Backup | Banco antigo exportado antes de qualquer mudança (estrutura e dados), fora do repositório |

## Detalhes

### Banco

- **Visitante** (`anon`): lê catálogo ativo, esportes, fotos públicas, abertura, equipe, textos, eventos publicados (sem o pedido interno ligado a eles) e o termo ativo. Executa: configurações públicas (sem a chave Pix), disponibilidade, prévia de orçamento, pedido, consulta do próprio pedido e do Pix **só com código + token**, assinatura de autorização.
- **Token do pedido**: 48 caracteres aleatórios; o banco guarda só o hash SHA-256. A equipe pode gerar um novo (o antigo deixa de funcionar), mas não consegue ver o original.
- **Tabelas de dinheiro** (`payments`, `payment_events`) e de autorizações (`consent_records`, `consent_athletes`): nem a equipe escreve direto; só pelas funções, que conferem o papel.
- **Funções**: todas com `search_path` fixo (migrações 0011 e 0012). Funções criadas no futuro nascem sem permissão pública (0012).
- **Preço**: sempre recalculado no servidor. O navegador manda só itens e quantidades.

### Migração 0015 (03/12/2026)

- Credenciais do Mercado Pago só nos segredos das Edge Functions; o site e o Studio nunca as veem (teste `pix` procura nos builds).
- Pagamento só é confirmado pelo webhook: assinatura `x-signature` conferida (HMAC-SHA256), pagamento consultado na API do Mercado Pago, valor conferido no banco, aviso repetido ignorado. Não existe botão de "já paguei".
- A função do Pix só gera cobrança para quem tem o link do pedido (código + token conferidos no banco). As funções internas (`prepare_deposit_pix`, `slot_available`, `hold_order_slot`) não são chamáveis pela API pública.
- Uma cobrança pendente por pedido (índice único): dois cliques não geram dois Pix.
- Só o responsável liga o Pix automático e altera o deslocamento.
- Verificador de segurança do Supabase depois da 0015 e 0016: nenhum aviso novo (o único que apareceu, caminho de busca do gatilho do CEP de origem, foi corrigido na 0016).

### Migração 0014 (02/12/2026)

- Foto pública só pode estar no bucket público (restrição no banco); visitante não vê rascunhos nem despublicadas (teste `seguranca`, banco bloco 20f).
- "Quem alterou" cada foto é gravado pelo banco a partir do login, nunca pelo navegador.
- Preços e serviços: operadora só lê; só o responsável altera (banco bloco 20e).
- Registro de alterações também em fotos, equipe, configurações e bloqueios de agenda.
- Nenhum papel administrativo vem de metadados editáveis pelo usuário: equipe e responsável saem da tabela `staff`.
- Verificador do Supabase depois da 0014: nenhum aviso novo.

### Verificador do Supabase (após a 0012)

Avisos que ficam, e por quê:

- *Funções `SECURITY DEFINER` chamáveis pela API* (10 pelo visitante, 17 por quem está logado): é o desenho do sistema. O visitante não tem acesso às tabelas; essas funções são a única porta e cada uma valida o que recebe. Três delas (`is_staff`, `is_owner`, `current_staff_id`) só respondem se quem chama é da equipe e são usadas pelas regras de RLS. As da equipe começam por `require_staff()` e, onde cabe, `is_owner()`. Testado nos blocos 4, 5, 6, 16b e 17c do teste do banco.
- *`rate_limit_hits` com RLS e sem política*: intencional, ninguém lê essa tabela pela API.
- *Extensão `btree_gist` no esquema `public`*: necessária para a restrição que impede conflito de agenda. Movê-la exige recriar essa restrição; risco baixo, fica como está.

Corrigido na 0012: três funções de gatilho que eram chamáveis pela API e nove funções sem `search_path` fixo.

### Edge Functions

- `travel-quote` e `site-rebuild` exigem JWT; `site-rebuild` exige também estar cadastrado na equipe e só aceita URL de Build Hook do Netlify (ou da Vercel).
- CORS: `ALLOWED_ORIGIN` aceita a lista dos dois endereços (site e Studio); origem fora da lista é bloqueada pelo navegador. Corrigido nesta revisão: antes aceitava um endereço só, o que bloquearia o botão do Studio.
- A URL do Build Hook fica só no segredo do Supabase, nunca no navegador.

### Site e Studio

- Página do pedido (`/pedido/...`) com `noindex` e `Referrer-Policy: no-referrer`: o token não vaza para outros sites.
- Studio com `X-Robots-Tag: noindex` e `Cache-Control: no-store`.
- Login do Studio só por link mágico para e-mails já cadastrados (`shouldCreateUser: false`). Falta desligar o cadastro aberto no painel do Supabase (ver o manual de publicação).

## LGPD

- **Minimização:** o pedido guarda nome, WhatsApp, e-mail opcional, endereço do jogo e atletas com camisa. Nada de CPF no pedido. CPF só na autorização de imagem, mascarado no comprovante.
- **IP:** nunca guardado. O limite de tentativas usa hash SHA-256 com sal, apagado depois de 2 dias.
- **Fotos:** metadados (inclusive GPS) removidos das fotos do site e das enviadas pelo Studio.
- **Transparência:** páginas de Privacidade, Termos, Pagamentos e cancelamento e Cookies; aviso de cookies; o site não usa cookies de rastreamento.
- **Consentimento:** aceite dos termos gravado com a versão; autorização de imagem com protocolo e divulgação opcional e separada.
- **Dados no Brasil:** projeto novo em São Paulo (sa-east-1). O antigo estava nos EUA (us-east-1).
- **Pendente:** revisão das páginas legais e do termo de imagem por advogado; e-mail do encarregado de dados nas páginas.

## Recomendações

1. Desligar o cadastro aberto e configurar as URLs do Auth antes de publicar.
2. Backup: o plano gratuito não oferece cópias automáticas para baixar. Exportar o banco toda semana (`supabase db dump`) ou passar para o plano Pro, que guarda cópias diárias.
3. Usar chave Pix aleatória em vez do CPF.
4. Rever os avisos do verificador do Supabase a cada nova migração.

### Migrações 0017 e 0018 — Pix direto (04/12/2026)

- O Mercado Pago saiu: `payment-pix`, `payment-create` e `payment-webhook` respondem 410. A parte da 0015 sobre "confirmação só pelo webhook" foi substituída pela conferência manual abaixo.
- Valores do Pix só no banco; o BR Code é montado no banco com a chave cadastrada e guardado no pagamento (trocar a chave não muda Pix antigos).
- Comprovante sozinho não confirma: vai para "Aguardando conferência"; só o responsável (owner) confirma, com o identificador da transação, ou recusa, com o motivo.
- Mesmo comprovante (SHA-256) e mesmo identificador de transação não servem para dois pedidos (índices únicos).
- Bucket `comprovantes` privado; só a equipe lê, por URL assinada de 5 minutos. A gravação passa pela função `payment-proof`, que confere o conteúdo real (JPG, PNG, WebP, PDF), 5 MB e 10 envios por hora por IP; as funções internas `proof_target` e `register_payment_proof` só aceitam a chave de serviço.
- Chave Pix: só o responsável altera; gatilho valida CPF/CNPJ (dígitos), celular, e-mail e chave aleatória; alterações no `audit_log`.
- Auditoria de chaves (04/12/2026): os 5 projetos do Netlify só têm a URL do Supabase e a chave pública (anon/publishable); nenhum segredo nos builds, no histórico do Git, em variáveis `VITE_` nem nas respostas das funções.
