# Teste ponta a ponta: contratação completa

Da página inicial até o pedido na visão da equipe, contra um Postgres local com todas as migrações.

1. `bash tests/e2e/db.sh` (Postgres 16 na porta 54330, com uma conta de responsável e chave Pix de teste)
2. `cd tests/e2e && npm install && node ponte.mjs &` (ponte que atende o site como o Supabase: papel `anon`, RLS e limites valendo)
3. Build do site apontando para a ponte e preview na porta 5177:
   `VITE_SUPABASE_URL=http://localhost:54400 VITE_SUPABASE_ANON_KEY=teste pnpm --filter @gk/site exec vite build --outDir /tmp/site-e2e`
   `pnpm --filter @gk/site exec vite preview --outDir /tmp/site-e2e --port 5177`
4. `python3 tests/e2e/contratacao.py` (Python com Playwright)

Simulado de fora: só o ViaCEP. O deslocamento fica "a calcular" porque o teste não usa chave do OpenRouteService.
5. `python3 tests/e2e/studio_para_site.py`: grava no banco o que o GK Studio grava ao enviar fotos (abertura, portfólio, equipe) e confere que o site mostra cada uma, sem publicar de novo. Desfaz tudo no fim.
