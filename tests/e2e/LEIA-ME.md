# Testes ponta a ponta

Site e GK Studio de verdade (builds de produção), contra um Postgres local com todas as migrações, atendido por uma ponte (`ponte.mjs`) que se comporta como o Supabase: papéis `anon` e `authenticated`, RLS, Storage (buckets `media` e `privado`, URLs assinadas, limites de tipo e tamanho) e as funções do banco.

Precisa de: Postgres 16, Node 20+, Python 3 com Playwright (Chromium).

```bash
bash tests/e2e/rodar.sh              # todos os roteiros
bash tests/e2e/rodar.sh horario      # só um
```

Cada roteiro começa com banco novo (`db.sh`: migrações 0001 em diante, responsável Kaique, operadora Ana Clara, uma pessoa logada que não é da equipe e chave Pix de teste). A sessão do Studio é posta no navegador por `sessao.py`, sem e-mail.

| Roteiro | O que confere |
| --- | --- |
| `contratacao.py` | A: do site ao pedido no Studio, CEP, partidas, camisa, aceite, Pix com QR, sinal e saldo |
| `studio_cms.py` | B e C: Gerenciar Site, fotos (rascunho, publicar, despublicar, trocar, apagar), o site muda sem publicar de novo |
| `horario.py` | D: seletor de horário, período reservado, jogo repetido e horário lotado |
| `pedidos_studio.py` | Pedidos chegando na hora, ações do pedido, agenda, clientes, financeiro |
| `seguranca.py` | E: o que cada papel pode e não pode, Storage, chaves fora dos builds |
| `identidade.py` | F: logo em todos os lugares e 171 combinações de página × largura |

Simulado de fora: só o ViaCEP. O deslocamento fica "a calcular" porque o teste não usa chave do OpenRouteService. Nenhum pagamento real.
