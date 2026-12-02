# Pendências — GK Mídias

## Bloqueiam a publicação

- [ ] Fotos e vídeos reais em alta resolução (hero: 4 a 6 horizontais com no mínimo 2400 px; portfólio: 20 a 40 com modalidade, evento e atleta)
- [x] Tabela de preços: valores do Instagram, os mesmos do GK Studio (02/12/2026). Cobertura avulsa segue combinada pelo WhatsApp
- [ ] Deslocamento: endereço-base, R$/km, franquia de km, taxa mínima, distância máxima, cidades isentas
- [x] Saldo de 70% no dia do jogo; sinal devolvido se o cliente cancelar até 24 h antes; a GK cancelando, sempre devolve (02/12/2026)
- [ ] Texto do termo de autorização revisado por advogado (hoje é rascunho e o sistema impede ativar sem revisão)
- [ ] Contas: Supabase e OpenRouteService (chave gratuita). Mercado Pago não é mais necessário: pagamento por Pix direto
- [x] Autorização de imagem das fotos do portfólio confirmada pelo Danilo (02/12/2026)
- [x] Citação dos clubes da lista de destaques confirmada (02/12/2026)

- [ ] Chave Pix, nome e cidade do recebedor no GK Admin → Configurações (o GK Studio antigo usa a chave CPF; recomendo uma chave aleatória)
- [ ] E-mail de atendimento e, se houver, CNPJ (aparecem nos Termos e na Política de privacidade)
- [ ] Revisão das páginas legais por um advogado, em especial o direito de arrependimento (art. 49 do CDC) frente à regra das 24 horas e a cláusula de direitos autorais

## Podem chegar durante o desenvolvimento

- [ ] @ do Instagram, WhatsApp oficial, e-mail e link da Banlek (tabela `settings`)
- [ ] Lista de esportes e categorias (tabela `sports`)
- [ ] Logotipo em SVG com versão clara para fundo escuro (o site usa hoje um wordmark tipográfico provisório)
- [x] Textos institucionais confirmados (02/12/2026)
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

## Decisões de 02/12/2026

13. Pagamento como na Tranças da Jhenny: Pix direto na chave da GK, com código copia e cola gerado pelo site (valor e código do pedido); a GK confirma pelo extrato no GK Admin. Substitui a decisão 4 (Mercado Pago), cujo código fica no projeto sem uso.
14. Sinal de 30% para garantir a data; saldo de 70% no dia do jogo.
15. Cancelamento pelo cliente até 24 h antes do jogo: sinal devolvido por Pix em até 7 dias; depois disso o sinal fica com a GK. Cancelamento pela GK: sempre devolve. Prazo ajustável no Admin.
16. Agendar exige aceite dos Termos, de Pagamentos e cancelamento e da Política de privacidade; a versão aceita fica gravada no pedido.
17. Configurações (inclusive a chave Pix) só podem ser alteradas pelo responsável.
