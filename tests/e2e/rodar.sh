#!/usr/bin/env bash
# Roda todos os testes ponta a ponta: cada roteiro com banco novo (migrações 0001 em diante),
# a ponte (ponte.mjs) e os dois aplicativos construídos para falar com ela.
# Uso: bash tests/e2e/rodar.sh            (todos)
#      bash tests/e2e/rodar.sh horario    (só um)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
E2E="$ROOT/tests/e2e"
cd "$E2E"
[ -d node_modules ] || npm install --silent

export VITE_SUPABASE_URL=http://localhost:54400 VITE_SUPABASE_ANON_KEY=teste VITE_SITE_URL=http://localhost:5177
echo "== construindo site e Studio para a ponte de teste"
(cd "$ROOT/apps/site" && npx vite build --outDir /tmp/site-e2e --emptyOutDir >/tmp/e2e-site.log 2>&1) || { echo "falha no build do site"; exit 1; }
(cd "$ROOT/apps/admin" && npx vite build --outDir /tmp/admin-e2e --emptyOutDir >/tmp/e2e-admin.log 2>&1) || { echo "falha no build do Studio"; exit 1; }
pkill -f "vite preview" 2>/dev/null; sleep 0.5

# Edge Functions do Pix (Deno, código real) + dublê do Mercado Pago. Chave de serviço só de teste (a ponte não confere assinatura).
DENO="${DENO:-$(command -v deno || echo "$E2E/node_modules/.bin/deno")}"
SERVICE_JWT="$(node -e 'const b=(o)=>Buffer.from(JSON.stringify(o)).toString("base64url");console.log(b({alg:"HS256",typ:"JWT"})+"."+b({role:"service_role"})+".teste")')"
pkill -f mp-teste.mjs 2>/dev/null; pkill -f "funcao.ts" 2>/dev/null; sleep 0.3
(nohup node "$E2E/mp-teste.mjs" >/tmp/e2e-mp.log 2>&1 &)
for pair in "payment-pix 54401" "payment-webhook 54402"; do
  read -r FN FP <<< "$pair"
  (SUPABASE_URL=http://localhost:54400 SUPABASE_SERVICE_ROLE_KEY="$SERVICE_JWT" SUPABASE_ANON_KEY=teste \
   MERCADOPAGO_ACCESS_TOKEN=TEST-0000-gk MERCADOPAGO_WEBHOOK_SECRET=segredo-de-teste MERCADOPAGO_API_URL=http://localhost:54403 \
   nohup "$DENO" run -A --no-config "$E2E/funcao.ts" "$FN" "$FP" >"/tmp/e2e-fn-$FN.log" 2>&1 &)
done
export FUNCOES=54401
(cd "$ROOT/apps/site" && nohup npx vite preview --outDir /tmp/site-e2e --port 5177 --strictPort >/tmp/e2e-prev-site.log 2>&1 &)
(cd "$ROOT/apps/admin" && nohup npx vite preview --outDir /tmp/admin-e2e --port 5190 --strictPort >/tmp/e2e-prev-admin.log 2>&1 &)

ALL=(contratacao horario studio_cms pedidos_studio seguranca identidade pix)
[ $# -gt 0 ] && ALL=("$@")
declare -A RES
for t in "${ALL[@]}"; do
  bash "$E2E/db.sh" >/tmp/e2e-db.log 2>&1 || { echo "falha ao criar o banco"; exit 1; }
  pkill -f ponte.mjs 2>/dev/null; sleep 0.3
  (nohup node "$E2E/ponte.mjs" >/tmp/e2e-ponte.log 2>&1 &)
  sleep 1.5
  echo; echo "================ $t"
  if python3 "$E2E/$t.py" > "/tmp/e2e-$t.log" 2>&1; then RES[$t]="passou"; else RES[$t]="FALHOU"; fi
  grep -E "^(ok|FALHA)" "/tmp/e2e-$t.log" | awk '{print $1}' | sort | uniq -c | tr '\n' ' '; echo
  grep -E "^FALHA|Traceback|Error" "/tmp/e2e-$t.log" | head -5
done
echo; echo "================ resumo"
fail=0
for t in "${ALL[@]}"; do echo "$t: ${RES[$t]}"; [ "${RES[$t]}" = "passou" ] || fail=1; done
exit $fail
