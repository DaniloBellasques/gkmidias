# Relatório de testes

Rodados em 02/12/2026, sobre o código desta entrega. Todos os números abaixo são resultados medidos, não estimativas.

## Resultado

| Teste | Resultado | Como repetir |
| --- | --- | --- |
| Motor de preços e Pix (`packages/core`) | 27 de 27 | `pnpm test` |
| Banco, migrações 0001 a 0018 num Postgres 16 | 45 verificações em 22 blocos, todas ok | `pnpm db:test` |
| A — Contratação completa, do site ao Studio, com QR do Pix (computador e celular) | 50 de 50 | `bash tests/e2e/rodar.sh contratacao` |
| B e C — Gerenciar Site: enviar, publicar, despublicar, trocar e apagar fotos; banners, portfólio, galerias, equipe, serviços, textos, logo; o site muda sem publicar de novo | 36 de 36 | `bash tests/e2e/rodar.sh studio_cms` |
| D — Seletor de horário: digitação, setas, atalhos, teclado, erros, celular; horário no resumo, no pedido e no Studio; mesmo jogo duas vezes e horário lotado recusados | 41 de 41 | `bash tests/e2e/rodar.sh horario` |
| Studio: pedidos chegando na hora, aprovação, Pix, agenda com bloqueios, clientes, financeiro | 14 de 14 | `bash tests/e2e/rodar.sh pedidos_studio` |
| E — Segurança: visitante, pessoa logada fora da equipe, operadora e responsável; Storage público e privado, URLs assinadas, nenhuma chave secreta nos builds | 45 de 45 | `bash tests/e2e/rodar.sh seguranca` |
| F — Logo e identidade em todos os lugares + 171 combinações de página × largura (360 a 1920 px) sem rolagem lateral nem erro | 33 de 33 | `bash tests/e2e/rodar.sh identidade` |
| Banco real (GK-MIDIAS-PROD) | migrações 0014, 0015 e 0016 aplicadas e conferidas; Edge Functions payment-pix, payment-webhook e travel-quote publicadas; verificador sem aviso novo. 0017 e 0018 aplicadas em 04/12/2026 (autorizado); payment-proof publicada (JWT), payment-pix e payment-webhook trocadas pela versão 410; BR Code do banco real igual ao do teste; visitante bloqueado em register_payment_proof, review_pix_payment, tabela payments e comprovantes; verificador sem tipo de aviso novo | ver abaixo |
| Pix direto (simulado, sem dinheiro real): configurações de pagamento no Studio (chave reaproveitada, CPF inválido, histórico, operador bloqueado); deslocamento fixo; pedido no computador e no celular (360 px); BR Code decodificado por um leitor independente (chave, valor, nome, CRC16); nenhuma chamada a gateway; comprovante falso recusado pelo conteúdo; comprovante válido → aguardando conferência; aviso no Studio; comprovante por link temporário; operador só vê; recusa com motivo; comprovante de outro pedido recusado; confirmação com identificador; mesmo identificador em outro pedido recusado; saldo; Financeiro; prazo vencido e novo Pix; segurança e builds | 49 de 49 | `bash tests/e2e/rodar.sh pix` |
| Edge Functions: verificação de tipos (Deno 2.9) | 5 de 5 sem erro | `deno check supabase/functions/*/index.ts` |

Os testes ponta a ponta rodam contra um Postgres com todas as migrações, atendido por uma ponte (`tests/e2e/ponte.mjs`) que se comporta como o Supabase: papéis `anon` e `authenticated`, RLS, Storage com as mesmas regras e limites dos buckets. Cada roteiro começa com banco novo. Os antigos `apps/admin/tests/*_simulado.py` testavam telas que foram substituídas pelo Gerenciar Site e não valem mais; ficaram no projeto só como histórico.

## Contratação simulada (e2e)

Contra um Postgres com todas as migrações, atendido por uma ponte que se comporta como o Supabase (papel `anon`, RLS e limites valendo). Conferido, no computador e no celular:

1. CEP 09820-700 preenche "Rua Antônio Meneghetti, 402 - Parque Terra Nova II, São Bernardo do Campo/SP".
2. Vídeo do jogo, **2 partidas**, com câmera profissional: o campo de partidas aparece uma vez só.
3. Orçamento do servidor: 2 × (R$ 60 + R$ 40) = **R$ 200**, sinal **R$ 60**.
4. Sem o aceite dos termos, o pedido não sai.
5. Atleta com camisa 10 fica ligado ao pedido.
6. A equipe vê o pedido (total, sinal, duração de 240 min, termos aceitos); o visitante não lê a tabela de pedidos.
7. Após a aprovação, a página do pedido mostra o Pix de R$ 60 com valor e código do pedido.
8. Confirmado o sinal, mostra o saldo de R$ 140. Uma segunda confirmação do sinal é recusada.

Simulado de fora: só o ViaCEP. O deslocamento fica "a calcular" porque ainda não existe chave do OpenRouteService.

## Banco real

No projeto GK-MIDIAS-PROD, como visitante (`anon`), dentro de uma transação desfeita no fim:

- pedido de 2 partidas + câmera: total R$ 200, sinal R$ 60;
- configurações públicas com o prazo de cancelamento (24 h) e **sem** a chave Pix;
- leitura direta da tabela de pedidos: recusada.

Depois: 0 pedidos e 0 clientes no banco, 13 itens no catálogo, 2 pessoas na equipe, bucket `media` criado.

Migração 0014 aplicada em 02/12/2026 e conferida no banco real: 19 fotos com seção, segunda foto de Kaique e Ana Clara ligada, bucket `privado` fechado (não público) com 4 regras, tabela de pedidos no Realtime. O verificador de segurança do Supabase não mostrou nenhum aviso novo (os que ficam estão explicados em SEGURANCA.md).

O teste pelo navegador contra o Supabase real fica para depois da publicação (ver o manual): este ambiente de trabalho não alcança o endereço do Supabase pela rede.

## Desempenho (Lighthouse 12, medido localmente)

Build de produção servido com compressão e cache, como o Netlify faz. Celular = perfil padrão do Lighthouse (4G lento simulado).

| Página | Celular | Computador |
| --- | --- | --- |
| Início | 90 · 100 · 100 · 100 (LCP 3,4 a 3,6 s) | 100 · 100 · 100 · 100 |
| Eventos | 90 · 100 · 100 · 100 | 99 · 100 · 100 · 100 |
| Agendar | 100 · 100 · 100 · 100 | 100 · 100 · 100 · 100 |
| Privacidade | 94 · 100 · 100 · 100 | — |
| Autorização | 95 · 100 · 100 · 100 | — |

Ordem: desempenho · acessibilidade · boas práticas · SEO. Todas acima de 90.

Melhorias feitas para chegar lá: versão de 960 px de cada foto (o celular baixava a de 1280) e as fotos 2 e 3 da abertura só baixam depois que a página terminou de carregar. O número final precisa ser conferido no endereço publicado, com o PageSpeed Insights, porque a rede e o servidor do Netlify mudam o resultado.

Acessibilidade (axe-core) no GK Studio: 0 violações nas telas testadas.

## O que não foi testado de verdade

- Login do Studio por e-mail, envio de fotos para o Storage real e a chegada de pedidos pelo Realtime real: dependem da equipe cadastrada no projeto novo. As mesmas operações passaram na ponte de teste; precisam ser repetidas no endereço publicado.
- OpenRouteService, WhatsApp Business e Build Hook do Netlify: faltam as contas e chaves.
- Pagamento: nenhum pagamento foi simulado em produção. O Pix é conferido pelo Kaique no extrato.

## O que não foi testado

Nenhuma transferência Pix real foi feita. O BR Code foi validado pelo algoritmo e pelo exemplo oficial do Banco Central, mas a leitura do QR por um aplicativo de banco e a chegada do dinheiro na conta só podem ser confirmadas com um Pix real de valor baixo, depois de cadastrar a chave da GK e com sua autorização.
