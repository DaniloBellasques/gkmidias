# Pendências — GK Mídias

## Bloqueiam a publicação

- [ ] Originais em alta resolução das fotos do portfólio. Hoje estão abaixo de 1280 px e aparecem pequenas: `jogo-goleiro`, `jogo-futsal`, `jogo-beach-tennis` (448 px), `jogo-premiacao` (448 px), `arte-parceria` (597 px), as sete `ig-*` (480 a 518 px, baixadas do Instagram) e as artes `arte-santos-sao-paulo` e `arte-palmeiras-vasco` (1080 px). As versões "grandes" dessas fotos que estavam no site v5 eram ampliações artificiais e não foram usadas. As fotos de estúdio (Kaique e Ana Clara) estão em 1706 px ou mais.
- [x] Tabela de preços: valores do Instagram, os mesmos do GK Studio (02/12/2026). Cobertura avulsa segue combinada pelo WhatsApp
- [ ] Deslocamento: decidir se cobra. Se sim, no Studio → Configurações de deslocamento: CEP de origem e taxa fixa, ou R$/km, km sem cobrança, taxa mínima e distância máxima. Vem desligado
- [x] Saldo de 70% no dia do jogo; sinal devolvido se o cliente cancelar até 24 h antes; a GK cancelando, sempre devolve (02/12/2026)
- [ ] Texto do termo de autorização revisado por advogado (hoje é rascunho e o sistema impede ativar sem revisão)
- [x] Supabase: projeto GK-MIDIAS-PROD em São Paulo, migrações aplicadas (02/12/2026)
- [x] Supabase: migração 0014 (Gerenciar Site, fotos, horário) aplicada (02/12/2026)
- [ ] Supabase: desligar cadastro aberto, URLs do Auth, convidar Kaique e Ana Clara, cadastrar na equipe, segredos das Edge Functions (ver PUBLICACAO-NETLIFY.md)
- [ ] Cadastrar no Studio (Configurações de pagamento) o tipo e a chave Pix da GK, o nome do beneficiário e a cidade; depois ligar o Pix na hora (ver PAGAMENTOS-PIX.md)
- [x] Migrações 0017 e 0018 aplicadas no GK-MIDIAS-PROD; `payment-proof` publicada; `payment-pix`/`payment-webhook` na versão 410 (04/12/2026)
- [ ] Publicar os novos site e Studio no Netlify (zips gk-site-pix-direto e gk-studio-pix-direto)
- [ ] Fazer um Pix real de valor baixo para a chave da GK e conferir o fluxo inteiro (teste com dinheiro real só com autorização)
- [ ] OpenRouteService (chave gratuita), só se o deslocamento for cobrado por km
- [ ] Confirmar que os dados do banco antigo são só de teste e podem ficar fora da migração (ver MIGRACAO-E-ROLLBACK.md)
- [ ] Aprovação final antes de publicar no Netlify
- [x] Autorização de imagem das fotos do portfólio confirmada pelo Danilo (02/12/2026)
- [x] Citação dos clubes da lista de destaques confirmada (02/12/2026)

- [ ] Chave Pix, nome e cidade do recebedor no GK Admin → Configurações (o GK Studio antigo usa a chave CPF; recomendo uma chave aleatória)
- [ ] E-mail de atendimento e, se houver, CNPJ (aparecem nos Termos e na Política de privacidade)
- [ ] Revisão das páginas legais por um advogado, em especial o direito de arrependimento (art. 49 do CDC) frente à regra das 24 horas e a cláusula de direitos autorais

## Podem chegar durante o desenvolvimento

- [ ] @ do Instagram, WhatsApp oficial, e-mail e link da Banlek (tabela `settings`)
- [ ] Lista de esportes e categorias (tabela `sports`)
- [x] Logo oficial aplicada no site e no Studio (menu, rodapé, favicons, ícones do app, imagem de compartilhamento), sem alteração (02/12/2026). Pode ser trocada no Studio → Gerenciar Site → Identidade visual. Uma versão em SVG ainda deixaria o logo mais nítido em telas grandes
- [x] Textos institucionais confirmados (02/12/2026)
- [ ] WhatsApp Business Platform: conta verificada e mensagens-modelo aprovadas
- [ ] Domínio próprio (opcional): hoje `VITE_SITE_URL` é https://gkmidias.netlify.app, no `netlify.toml`
- [ ] Build Hook do Netlify guardado no segredo `SITE_BUILD_HOOK_URL` do Supabase (botão "Atualizar prévias do site")
- [ ] Trocar a foto ilustrativa do estádio (fundo padrão das faixas das páginas internas e imagem de compartilhamento) por uma foto real da GK
- [x] QR code do Pix na página do pedido, junto do copia e cola (02/12/2026)
- [ ] Código das outras versões publicadas (gkmidias.netlify.app, gk-midia.netlify.app, GK Studio), se houver algo aprovado nelas que precise entrar aqui
- [ ] Vídeo de referência mencionado no primeiro briefing

## Decisões tomadas (01/12/2026)

1. Sinal cobrado só depois que a GK confirma a data; a data trava quando o provedor confirma o pagamento.
2. Orçamento automático aparece no site, marcado como sujeito à confirmação.
3. ~~Base azul-marinho e grafite; verde-limão só em estado ativo.~~ Substituída em 01/12/2026: azul profundo + dourado (ver abaixo).
4. Pix dinâmico via Mercado Pago com webhook.
5. ~~Hospedagem na Vercel.~~ Substituída em 02/12/2026: Netlify, mantendo os endereços atuais.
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

## Decisões do briefing "Redesign premium, banco de dados e integração GK Studio" (02/12/2026)

18. Banco novo GK-MIDIAS-PROD em São Paulo, plano gratuito, o mesmo para site e Studio. O antigo fica intacto.
19. Publicação no Netlify, nos endereços atuais, só depois da aprovação final.
20. Equipe na página inicial: Kaique (fundador, fotografia e vídeo) e Ana Clara (equipe GK Mídias), sem cargos inventados; textos, fotos e equipe editáveis no Studio.
21. Agendamento com número de partidas (1 a 10) e atletas com número da camisa.

## Decisões do briefing "Finalização, integração e experiência do usuário" (02/12/2026)

22. Studio com barra lateral e a área **Gerenciar Site** (visão geral, página inicial, portfólio, galerias, equipe, serviços e preços, identidade visual, textos, contato, redes sociais, configurações comerciais).
23. Fotos novas entram como rascunho no bucket privado; só vão para o bucket público ao publicar, com a confirmação de autorização de imagem. Despublicar devolve ao privado. Apagar remove o arquivo e todas as versões.
24. Cada foto é otimizada no navegador antes de subir: sem metadados (localização da câmera some), versões de 640 a 1920 px em JPEG e WebP, nunca ampliada.
25. "Quem faz a GK" com duas fotos por pessoa, legendas e a frase da Ana Clara com barra e assinatura em dourado.
26. Horário do jogo escolhido num seletor próprio (digitação HH:MM, setas, atalhos); o pedido mostra o horário do jogo e o período reservado para a cobertura. O servidor recusa o mesmo jogo enviado duas vezes e horário com a equipe toda ocupada.
27. Preços e serviços: só o responsável altera. Pedidos antigos guardam o valor da época.

## Decisões do briefing "Atualização e implementação" (03/12/2026)

28. Pix do sinal gerado na hora pelo Mercado Pago (integração que já existia no projeto) e confirmado só pelo webhook. Horário segurado por 30 minutos (editável, mínimo de 30). Vem desligado até as credenciais serem cadastradas.
29. Pedido com deslocamento "a calcular" continua passando pela equipe antes do Pix.
30. Deslocamento ligável no Studio, com taxa fixa ou por km a partir do CEP de origem. Vem desligado. Ligado, o CEP do local é obrigatório e a taxa entra no total e no sinal. Pedidos antigos guardam o valor da época.
31. Repositório no GitHub sem arquivos `.env`, nem no histórico.
29. Pix direto na chave da GK, com comprovante e confirmação manual do responsável (04/12/2026). Substitui a decisão 28: nada de Mercado Pago, outro gateway ou API bancária.
