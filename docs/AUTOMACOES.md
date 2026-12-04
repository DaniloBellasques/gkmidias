# Automações

Cada automação, onde ela mora e como é testada. Nenhuma foi removida no redesign.

| Automação | O que faz | Onde está | Teste |
| --- | --- | --- | --- |
| Orçamento | Soma serviço, adicionais e deslocamento; mostra o valor enquanto o cliente preenche | `packages/core/src/pricing.ts` (navegador) e `compute_quote` (banco, que é quem vale) | core, banco blocos 1 a 4, e2e |
| Número de partidas | 1 a 10 partidas; multiplica preço e duração da agenda (até 12 h) | `Agendar.tsx` (campo "Quantas partidas?") e `create_booking_request` (migração 0009) | banco bloco 17a, e2e "2 partidas" |
| Número da camisa | Lista opcional de atletas (até 30) com camisa de até 4 caracteres, ligada ao pedido | `Agendar.tsx` (etapa Atletas) e `create_booking_request` → `athletes` + `order_athletes` | banco bloco 17a, e2e "camisa 10" |
| Escolha de serviço | Serviços com preço entram no carrinho; os "sob orçamento" mandam para o WhatsApp | `Agendar.tsx` + bloqueio de valor zero no banco (0008) | banco bloco 4 |
| Busca de CEP | Preenche rua, bairro, cidade e UF pelo ViaCEP; o cliente completa o número | `Agendar.tsx` | e2e "CEP preencheu o endereço" |
| Deslocamento | Distância real de rota (OpenRouteService) a partir da base; sem chave, "a calcular" | Edge Function `travel-quote` + `compute_travel` | banco bloco 2; a chave ORS ainda não existe |
| Sinal | 30% do total, arredondado; saldo de 70% no dia do jogo | `split_deposit` e `packages/core` | core, banco bloco 1 |
| Agenda | Dias livres, "a consultar" e lotados; reserva provisória ao aprovar; conflito por pessoa impossível | `get_availability`, `approve_order_date`, restrição `exclude using gist`, `expire_holds` | banco blocos 6 e 10 |
| Pix | Código copia e cola com chave, valor e código do pedido, só para quem tem o link | `packages/core/src/pix.ts` + `get_order_payment_info` | core (CRC conferido com o exemplo do Banco Central), banco bloco 15b, e2e |
| Confirmação de pagamento | O Kaique confere o extrato e confirma no Studio; sem sinal duplo, sem valor acima do total | `register_manual_payment` (0010) | banco blocos 7, 9 e 18c, e2e "sinal não é cobrado duas vezes" |
| Cancelamento | Cliente até 24 h antes: devolve o sinal; depois, fica com a GK; a GK cancelando: sempre devolve | `cancel_order` (0008), prazo em Configurações | banco blocos 15c e 15d |
| Novo link do pedido | Gera outro link e invalida o anterior, com registro de quem fez | `reissue_order_link` | banco blocos 16a e 16b |
| Notificações | Fila no banco a cada mudança de status; o Studio monta a mensagem de WhatsApp pronta | tabela `notifications`, função `notify` (envio automático pela Meta, quando houver conta) | banco |
| Termos | Pedido só sai com o aceite; a versão aceita fica gravada | `create_booking_request` (0008) | banco bloco 15a, e2e "exige aceite" |
| Autorização de imagem | Responsável assina pelo site, recebe protocolo; CPF mascarado no comprovante | `/autorizacao` + `sign_consent` | banco bloco 11 |
| LGPD | Páginas de privacidade, termos, pagamentos e cookies; aviso de cookies; IP guardado só como hash | `pages/Legal.tsx`, `CookieNotice.tsx`, `hit_rate_limit` | e2e, banco bloco 18b |
| Gerenciar Site | Abertura, banners, portfólio, galerias, equipe (2 fotos por pessoa), foto de cada serviço, textos, logo e redes sociais editados no Studio; o site lê do banco e muda sem publicar de novo | `apps/admin/src/panel/Site.tsx`, `site_texts`, `site_images`, `hero_slides`, `team_members`, `settings` (0009, 0014) | banco blocos 17 e 20, e2e `studio_cms` |
| Fotos | Rascunho no bucket privado → publicar (com autorização de imagem) → público; despublicar volta ao privado; trocar mantém textos e posição; apagar remove todas as versões. Sem metadados, versões 640–1920 px em JPEG e WebP, sem ampliar | `apps/admin/src/lib/media.ts`, `MediaLibrary.tsx`, buckets `media` e `privado` (0014) | banco bloco 20d, e2e `studio_cms` e `seguranca` |
| Horário do jogo | Seletor próprio (HH:MM digitado, setas, atalhos 08:00 a 20:00, teclado); resumo mostra horário do jogo e período reservado; fuso America/Sao_Paulo | `TimePicker.tsx`, `Agendar.tsx`, `create_booking_request` (0014) | banco bloco 20a, e2e `horario` |
| Jogo repetido e horário lotado | O mesmo jogo (WhatsApp, data, horário) não entra duas vezes; período com a equipe toda ocupada é recusado | `create_booking_request` (0014) | banco blocos 20b e 20c, e2e `horario` |
| Pedido novo no Studio | Aparece na lista na hora, com aviso, sem recarregar | Realtime na tabela `orders` (0014) + `Orders.tsx` | e2e `pedidos_studio` |
| QR do Pix | Página do pedido mostra o QR além do copia e cola | `Pedido.tsx` | e2e `contratacao` |
| Pix do sinal na hora | BR Code na chave da GK gerado no banco, horário segurado pelo prazo, comprovante enviado pelo cliente, aviso no Studio, confirmação manual do responsável, página atualiza sozinha, novo Pix depois do prazo | `prepare_pix_payment`, `payment-proof`, `register_payment_proof`, `review_pix_payment` (0018) | banco blocos 21 e 22, e2e `pix` |
| Reservas vencidas | Liberadas a cada 5 minutos (pg_cron) e ignoradas na agenda mesmo antes da limpeza | `expire_holds`, `slot_available` (0015) | banco bloco 21f, e2e `pix` |
| Deslocamento configurável | Liga/desliga, taxa fixa ou por km a partir do CEP de origem; CEP do local obrigatório quando ligado; taxa no total e no sinal | `compute_travel`, `create_booking_request` (0015), `Settings.tsx` | banco blocos 21a a 21c, e2e `pix` |
| Páginas de compartilhamento | Cada evento publicado ganha página própria, sitemap e prévia; o botão do Studio reconstrói o site | `scripts/prerender.mjs` + Edge Function `site-rebuild` | build |
| Limite de tentativas | 6 pedidos e 10 autorizações por hora por IP; 30 cálculos de deslocamento | gatilhos da 0010 e `travel-quote` | banco bloco 18a |

## O que depende de conta ou chave externa

- **Deslocamento:** chave gratuita do OpenRouteService e o endereço-base, R$/km e franquia preenchidos no Studio.
- **WhatsApp automático:** conta verificada no WhatsApp Business Platform e mensagens-modelo aprovadas. Sem isso, o Studio continua com os botões de mensagem pronta.
- **Mercado Pago:** não é usado. `payment-pix`, `payment-create` e `payment-webhook` respondem 410 (código antigo no histórico do Git).
