# Pendências — GK Mídias

## Bloqueiam a publicação

- [ ] Fotos e vídeos reais em alta resolução (hero: 4 a 6 horizontais com no mínimo 2400 px; portfólio: 20 a 40 com modalidade, evento e atleta)
- [ ] Tabela de preços: cobertura Pacote (por atleta? mínimo?), Avulso (há taxa?), adicionais, duração de cada serviço
- [ ] Deslocamento: endereço-base, R$/km, franquia de km, taxa mínima, distância máxima, cidades isentas
- [ ] Prazo do saldo de 70% e política de cancelamento ou remarcação (o sinal é devolvido?)
- [ ] Texto do termo de autorização revisado por advogado (hoje é rascunho e o sistema impede ativar sem revisão)
- [ ] Contas: Supabase, Mercado Pago (token + segredo do webhook), OpenRouteService (chave gratuita)

## Podem chegar durante o desenvolvimento

- [ ] @ do Instagram, WhatsApp oficial, e-mail e link da Banlek (tabela `settings`)
- [ ] Lista de esportes e categorias (tabela `sports`)
- [ ] Logotipo em SVG com versão clara para fundo escuro (o site usa hoje um wordmark tipográfico provisório)
- [ ] Confirmar textos institucionais marcados com CONFIRMAR em `apps/site/src/content.ts`
- [ ] WhatsApp Business Platform: conta verificada e mensagens-modelo aprovadas
- [ ] Domínio

## Decisões tomadas (01/12/2026)

1. Sinal cobrado só depois que a GK confirma a data; a data trava quando o provedor confirma o pagamento.
2. Orçamento automático aparece no site, marcado como sujeito à confirmação.
3. Base azul-marinho e grafite; verde-limão só em estado ativo.
4. Pix dinâmico via Mercado Pago com webhook.
5. Hospedagem na Vercel.
6. Fotos avulsas na Banlek, por link do álbum em cada evento.
7. Wordmark no menu e no hero; mascote na seção Sobre e no favicon.
