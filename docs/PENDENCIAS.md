# Pendências — GK Mídias

## Bloqueiam a publicação

- [ ] Fotos e vídeos reais em alta resolução (hero: 4 a 6 horizontais com no mínimo 2400 px; portfólio: 20 a 40 com modalidade, evento e atleta)
- [ ] Tabela de preços: cobertura Pacote (por atleta? mínimo?), Avulso (há taxa?), adicionais, duração de cada serviço
- [ ] Deslocamento: endereço-base, R$/km, franquia de km, taxa mínima, distância máxima, cidades isentas
- [ ] Prazo do saldo de 70% e política de cancelamento ou remarcação (o sinal é devolvido?)
- [ ] Texto do termo de autorização revisado por advogado (hoje é rascunho e o sistema impede ativar sem revisão)
- [ ] Contas: Supabase, Mercado Pago (token + segredo do webhook), OpenRouteService (chave gratuita)
- [ ] Autorização de imagem das pessoas que aparecem nas fotos do portfólio tiradas do Instagram (há atletas menores); confirmar antes de publicar
- [ ] Confirmar se pode citar no site os clubes da lista de destaques (Copinha, Palmeiras, Água Santa, São Caetano, Audax)

## Podem chegar durante o desenvolvimento

- [ ] @ do Instagram, WhatsApp oficial, e-mail e link da Banlek (tabela `settings`)
- [ ] Lista de esportes e categorias (tabela `sports`)
- [ ] Logotipo em SVG com versão clara para fundo escuro (o site usa hoje um wordmark tipográfico provisório)
- [ ] Confirmar textos institucionais marcados com CONFIRMAR em `apps/site/src/content.ts`
- [ ] WhatsApp Business Platform: conta verificada e mensagens-modelo aprovadas
- [ ] Domínio, e com ele `VITE_SITE_URL` nos projetos do site e do Admin na Vercel (prévias de compartilhamento e sitemap)
- [ ] Deploy Hook da Vercel guardado no segredo `VERCEL_DEPLOY_HOOK_URL` do Supabase (botão "Atualizar prévias do site")
- [ ] Trocar a foto ilustrativa do estádio (faixa da página inicial e imagem padrão de compartilhamento) por uma foto real da GK
- [ ] Código das outras versões publicadas (gk-midias.netlify.app, gk-midia.netlify.app, GK Studio), se houver algo aprovado nelas que precise entrar aqui
- [ ] Vídeo de referência mencionado no primeiro briefing

## Decisões tomadas (01/12/2026)

1. Sinal cobrado só depois que a GK confirma a data; a data trava quando o provedor confirma o pagamento.
2. Orçamento automático aparece no site, marcado como sujeito à confirmação.
3. ~~Base azul-marinho e grafite; verde-limão só em estado ativo.~~ Substituída em 01/12/2026: azul profundo + dourado (ver abaixo).
4. Pix dinâmico via Mercado Pago com webhook.
5. Hospedagem na Vercel.
6. Fotos avulsas na Banlek, por link do álbum em cada evento.
7. Wordmark no menu e no hero; mascote na seção Sobre e no favicon.

## Decisões do briefing "Nova experiência digital" (01/12/2026)

8. Identidade azul profundo (#07172F, #102B50, #183A65) + dourado (#C6A04A, #E2C477); sem verde, roxo ou vermelho, inclusive em mensagens de erro.
9. Serviços continuam como primeira seção da página inicial; faixa grande de foto logo depois.
10. Eventos, equipes e campeonatos em tabelas novas, publicados pelo GK Admin; cada um com página e endereço próprios.
11. Páginas pré-renderizadas no build (sem trocar React + Vite); reconstrução por Deploy Hook ao publicar.
12. Fotos sobem ao site em versão web (máx. 2400 px); sem confirmação de autorização de imagem ficam ocultas.
