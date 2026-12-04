"""Pix direto na chave da GK, do Studio ao pagamento conferido — SIMULADO (nenhum dinheiro é movimentado).
O BR Code é conferido por um decodificador independente (TLV + CRC16) escrito aqui, não pelo código do site.
A função payment-proof (comprovante) roda de verdade, no Deno. Não há Mercado Pago em nenhum ponto."""
import json, re, struct, subprocess, sys, urllib.request, zlib
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
from sessao import login

SITE = "http://localhost:5177"
STUDIO = "http://localhost:5190"
API = "http://localhost:54400"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
KEY = "+5511932191997"
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def sql(q):
    r = subprocess.run(PSQL + ["-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ""

def http(method, url, data=None, headers=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(data).encode() if data is not None else None, headers={"content-type": "application/json", "apikey": "teste", **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, r.read()
    except urllib.error.HTTPError as e: return e.code, e.read()

# ---------------------------------------------------------------- decodificador independente do BR Code (EMV)
def crc16(s: str) -> str:
    crc = 0xFFFF
    for ch in s.encode():
        crc ^= ch << 8
        for _ in range(8): crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return f"{crc:04X}"

def tlv(s: str) -> dict:
    out, i = {}, 0
    while i < len(s):
        k, n = s[i:i + 2], int(s[i + 2:i + 4]); out[k] = s[i + 4:i + 4 + n]; i += 4 + n
    return out

def brcode_ok(code: str, amount: str, key: str, name: str):
    f = tlv(code); acc = tlv(f.get("26", ""))
    checks = {
        "formato 01": f.get("00") == "01", "GUI do Pix": acc.get("00") == "br.gov.bcb.pix", "chave": acc.get("01") == key,
        "moeda BRL": f.get("53") == "986", "valor": f.get("54") == amount, "país": f.get("58") == "BR", "beneficiário": f.get("59") == name,
        "CRC16": f.get("63") == crc16(code[:-4]) and code[-8:-4] == "6304",
    }
    return [k for k, v in checks.items() if not v]

def png(seed: int) -> bytes:
    raw = b"".join(b"\x00" + bytes([(seed * 37 + x) % 256 for x in range(12)]) for _ in range(4))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 4, 4, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

for i, name in ((1, "comprovante-1.png"), (2, "comprovante-2.png"), (3, "comprovante-3.png")):
    open(f"/tmp/{name}", "wb").write(png(i))
open("/tmp/nao-e-comprovante.png", "w").write("isto é texto, não imagem")

def viacep(route):
    route.fulfill(content_type="application/json", body=json.dumps({"cep": "09820-700", "logradouro": "Rua Antônio Meneghetti", "bairro": "Parque Terra Nova II", "localidade": "São Bernardo do Campo", "uf": "SP"}))

def to_game_step(pg, day):
    pg.goto(SITE + "/agendar", wait_until="networkidle"); pg.wait_for_timeout(600)
    if pg.locator("button:has-text('Entendi')").count(): pg.click("button:has-text('Entendi')")
    if day.month != date.today().month: pg.click("button[aria-label='Próximo mês']")
    pg.click(f"button.cal-day[aria-label^='{day.day} de {MONTHS[day.month - 1]}']")
    pg.click("button:has-text('Continuar')")
    pg.wait_for_selector("input.tp-input")

def game(pg, team, hora):
    for lab, val in (("Esporte", "Futsal"), ("Categoria", "Sub-13")):
        el = pg.get_by_label(lab)
        if el.evaluate("e => e.tagName") == "SELECT": el.select_option(index=1)
        else: el.fill(val)
    pg.get_by_label("Horário do jogo").fill(hora.replace(":", ""))
    pg.get_by_label("Seu clube ou time").fill(team)
    pg.get_by_label("Campeonato").fill("Copa Pix")
    pg.get_by_label("Local do jogo").fill("Ginásio Central")

def book(pg, day, team, hora, phone, cep=True):
    to_game_step(pg, day); game(pg, team, hora)
    if cep:
        pg.get_by_label("CEP do local").fill("09820700")
        pg.wait_for_function("document.querySelector('input[autocomplete=street-address]').value.includes('Meneghetti')")
        pg.get_by_label("Número").fill("402")
    else:
        pg.locator("input[autocomplete=street-address]").fill("Rua das Flores, 100 - Centro, São Bernardo do Campo/SP")
    pg.wait_for_timeout(500)
    pg.click("button:has-text('Continuar')")
    try:
        pg.wait_for_selector("input[name=format]", timeout=5000)
    except Exception:  # celular: o primeiro toque pode cair durante o ajuste do layout depois do CEP
        pg.click("button:has-text('Continuar')")
        pg.wait_for_selector("input[name=format]", timeout=8000)
    pg.locator("input[name=format]").first.check()
    pg.locator("label.choice:has-text('Vídeo do jogo') input").check()
    pg.click("button:has-text('Continuar')")
    pg.click("button[aria-label='Aumentar Quantidade de atletas']")
    pg.wait_for_timeout(800)
    pg.click("button:has-text('Continuar')")
    pg.get_by_label("Seu nome").fill("Responsável Pix"); pg.get_by_label("WhatsApp com DDD").fill(phone)
    pg.click("button:has-text('Continuar')"); pg.locator(".accept input").check(); pg.click("button:has-text('Enviar pedido')")

def send_proof(pg, path):
    if pg.locator("button:has-text('Já realizei o pagamento')").count(): pg.click("button:has-text('Já realizei o pagamento')")
    pg.set_input_files("input[type=file]", path)
    pg.click("button:has-text('Enviar comprovante')")

with sync_playwright() as p:
    b = p.chromium.launch()

    # ------------------------------------------------------------ Studio: configurações de pagamento e deslocamento (responsável)
    sctx = b.new_context(viewport={"width": 1280, "height": 900}); login(sctx, "kaique")
    sp = sctx.new_page(); sp.on("pageerror", lambda e: errors.append(f"erro JS no Studio: {e}"))
    sp.goto(STUDIO + "/site/comercial"); sp.wait_for_selector("legend:has-text('Configurações de pagamento')")
    ok(sp.locator("text=Mercado Pago").count() == 0, "Studio: nenhuma menção ao Mercado Pago nas configurações")
    ok(sp.input_value("input[placeholder='(11) 99999-9999']") == KEY, "Studio: chave Pix existente reaproveitada (celular)")
    sp.get_by_label("Tipo da chave").select_option("cpf")
    sp.get_by_label("Chave Pix").fill("111.111.111-11")
    ok("CPF inválido" in sp.inner_text(".page"), "Studio: CPF inválido avisado antes de salvar")
    sp.get_by_label("Tipo da chave").select_option("phone")
    sp.get_by_label("Chave Pix").fill("(11) 93219-1997")
    ok(f"Será usada como {KEY}" in sp.inner_text(".page"), "Studio: mostra a chave no formato do banco")
    sp.locator("label.check:has-text('Mostrar o Pix do sinal logo depois do pedido') input").check()
    sp.click("button:has-text('Salvar')"); sp.wait_for_selector("text=Salvo.")
    ok(sql("select pix_auto::text || pix_key_type || pix_key from public.settings") == f"truephone{KEY}", "Studio: Pix na hora ligado; chave salva normalizada")
    ok(sql("select count(*) > 0 from public.audit_log where table_name = 'settings'") == "t", "histórico: alteração das configurações registrada")
    sp.goto(STUDIO + "/site/deslocamento"); sp.wait_for_selector("h1:has-text('Configurações de deslocamento')")
    sp.locator("label.check:has-text('Cobrar deslocamento') input").check()
    sp.get_by_label("CEP de origem").fill("09750000"); sp.get_by_label("Como calcular").select_option("fixed")
    sp.get_by_label("Valor da taxa (R$)").fill("50,00"); sp.click("button:has-text('Salvar')"); sp.wait_for_selector("text=Vale para os próximos pedidos")
    octx = b.new_context(viewport={"width": 1280, "height": 900}); login(octx, "ana")
    op = octx.new_page(); op.goto(STUDIO + "/site/comercial"); op.wait_for_selector("legend:has-text('Configurações de pagamento')")
    ok(op.locator("button:has-text('Salvar')").count() == 0, "Studio: operador não altera a chave Pix")

    # ------------------------------------------------------------ cliente: Pix direto, comprovante, conferência
    for label, opts, day, phone, hora in (("desktop", {"viewport": {"width": 1280, "height": 900}}, date.today() + timedelta(days=9), "(11) 98888-2001", "15:00"),
                                          ("celular", {"viewport": {"width": 360, "height": 740}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2}, date.today() + timedelta(days=10), "(11) 98888-2002", "16:00")):
        print(f"\n== {label}")
        ctx = b.new_context(**opts, extra_http_headers={"x-test-ip": f"198.51.100.{50 if label == 'desktop' else 51}"}); ctx.route("https://viacep.com.br/**", viacep)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
        mp_calls = []
        pg.on("request", lambda r: ("mercadopago" in r.url or "payment-pix" in r.url) and mp_calls.append(r.url))
        book(pg, day, f"Time Pix {label}", hora, phone)
        pg.wait_for_url("**/pedido/GK-*", timeout=15000)
        code = re.search(r"/pedido/(GK-[A-Z0-9]+)", pg.url).group(1)
        pg.wait_for_selector("input[aria-label='Pix copia e cola']", timeout=15000)
        title = pg.inner_text("#pix-title").replace("\xa0", " ")
        ok(title == "Pague o sinal por Pix: R$ 33,00", f"[{label}] {code}: sinal de 30% sobre R$ 110 (R$ 60 + R$ 50 de deslocamento) = R$ 33")
        pix = pg.input_value("input[aria-label='Pix copia e cola']")
        bad = brcode_ok(pix, "33.00", KEY, "GK MIDIAS")
        ok(not bad, f"[{label}] BR Code válido (formato, GUI, chave da GK, valor, beneficiário, CRC16) {bad}")
        ok("mercadopago" not in pix.lower() and not mp_calls, f"[{label}] sem Mercado Pago no código nem em nenhuma chamada")
        ok(pg.locator("svg[role=img][aria-label^='QR Code Pix']").count() == 1 and "GK MIDIAS" in pg.inner_text(".pay"), f"[{label}] QR Code e nome do beneficiário")
        ok(re.search(r"\d\d:\d\d$", pg.inner_text(".pay-left")) is not None, f"[{label}] prazo com contagem regressiva")
        st = sql(f"select o.status || '|' || e.status || '|' || p.status || '|' || p.provider || '|' || p.amount_cents || '|' || p.pix_key from public.orders o join public.events e on e.order_id = o.id join public.payments p on p.order_id = o.id where o.code = '{code}'")
        ok(st == f"awaiting_deposit|hold|pending|pix_direto|3300|{KEY}", f"[{label}] banco: horário segurado, Pix direto registrado com a chave ({st})")
        pg.reload(); pg.wait_for_selector("input[aria-label='Pix copia e cola']")
        ok(pg.input_value("input[aria-label='Pix copia e cola']") == pix and sql(f"select count(*) from public.payments p join public.orders o on o.id = p.order_id where o.code = '{code}'") == "1", f"[{label}] recarregar mostra o mesmo Pix")
        ok(pg.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), f"[{label}] sem rolagem lateral")
        pg.screenshot(path=f"pix-direto-{label}.png", full_page=True)

        send_proof(pg, "/tmp/nao-e-comprovante.png")
        pg.wait_for_selector(".pay-proof .error")
        ok("foto (JPG, PNG ou WebP) ou um PDF" in pg.inner_text(".pay-proof .error"), f"[{label}] arquivo que não é imagem nem PDF é recusado pelo conteúdo")
        send_proof(pg, f"/tmp/comprovante-{1 if label == 'desktop' else 3}.png")
        pg.wait_for_selector(".pay-state", timeout=15000)
        ok("Aguardando conferência" in pg.inner_text(".pay-state"), f"[{label}] depois do comprovante: aguardando conferência")
        st = sql(f"select p.status || '|' || (p.proof_path like o.id || '/%') || '|' || p.proof_mime from public.payments p join public.orders o on o.id = p.order_id where o.code = '{code}'")
        ok(st == "under_review|true|image/png", f"[{label}] comprovante guardado no bucket privado ({st})")
        ok(sql(f"select o.status from public.orders o where o.code = '{code}'") == "awaiting_deposit", f"[{label}] comprovante sozinho não confirma nada")
        pg.screenshot(path=f"pix-conferencia-{label}.png", full_page=True)
        if label == "desktop": codeA, pageA, ctxA = code, pg, ctx
        else: codeB = code; ctx.close()

    # o mesmo comprovante em outro pedido é recusado
    st, body = http("POST", API + "/rest/v1/rpc/proof_target", {"order_code": codeB, "token": "x", "p_sha256": "0" * 64})
    ok(st in (401, 403), f"visitante não chama a função interna do comprovante ({st})")

    # ------------------------------------------------------------ Studio: aviso, comprovante, recusa e confirmação
    print("\n== Studio")
    sp.goto(STUDIO + "/pedidos"); sp.wait_for_selector("text=comprovantes para conferir")
    ok(True, "Studio: aviso de comprovantes para conferir na lista de pedidos")
    sp.click(f"tr:has-text('{codeA}') a"); sp.wait_for_selector("h2:has-text('Conferir o Pix do sinal')")
    with sp.expect_popup() as pop: sp.click("button:has-text('Ver comprovante')")
    pr = pop.value; pr.wait_for_url("**/object/sign/comprovantes/**", timeout=15000)
    ok("/storage/v1/object/sign/comprovantes/" in pr.url, "Studio: comprovante abre por link temporário assinado")
    pr.close()
    op.goto(STUDIO + "/pedidos"); op.wait_for_selector(f"text={codeA}"); op.click(f"tr:has-text('{codeA}') a"); op.wait_for_selector("h2:has-text('Conferir o Pix do sinal')")
    ok(op.locator("text=Só o responsável confirma ou recusa pagamentos").count() == 1 and op.locator("button:has-text('Confirmar pagamento recebido')").count() == 0, "Studio: operador vê, mas não confirma")
    octx.close()
    sp.get_by_label("Motivo da recusa").fill("Não encontrei o Pix no extrato")
    sp.click("button:has-text('Recusar pagamento')"); sp.wait_for_selector("text=Pagamento recusado. O cliente vê o motivo")
    pageA.wait_for_selector("text=O comprovante anterior não foi aceito", timeout=15000)
    ok(pageA.input_value("input[aria-label='Pix copia e cola']") == sql(f"select pix_copy_paste from public.payments p join public.orders o on o.id = p.order_id where o.code = '{codeA}'"), "cliente vê o motivo e o mesmo Pix de novo")
    send_proof(pageA, "/tmp/comprovante-3.png")
    pageA.wait_for_selector(".pay-proof .error")
    ok("já foi enviado antes" in pageA.inner_text(".pay-proof .error"), "o comprovante de outro pedido não é aceito")
    send_proof(pageA, "/tmp/comprovante-2.png"); pageA.wait_for_selector(".pay-state", timeout=15000)
    sp.reload(); sp.wait_for_selector("h2:has-text('Conferir o Pix do sinal')")
    sp.get_by_label("Identificador da transação").fill("abc")
    ok(sp.locator("button:has-text('Confirmar pagamento recebido')").is_disabled(), "Studio: confirmar exige o identificador da transação")
    tid = "E18236120202612041530s0123456789ab"
    sp.get_by_label("Identificador da transação").fill(tid)
    sp.click("button:has-text('Confirmar pagamento recebido')"); sp.wait_for_selector("p.ok:has-text('Pagamento confirmado')")
    ok(sql(f"select o.status || '|' || e.status || '|' || p.status || '|' || p.provider_payment_id from public.orders o join public.events e on e.order_id = o.id join public.payments p on p.order_id = o.id where o.code = '{codeA}' and p.kind = 'deposit'") == f"confirmed|confirmed|confirmed|{tid.upper()}",
       "confirmação: pedido, agenda e pagamento confirmados com o identificador")
    pageA.wait_for_selector("h1:has-text('Confirmado')", timeout=15000)
    pageA.wait_for_selector("#pix-title:has-text('saldo')", timeout=15000)
    ok("R$ 77,00" in pageA.inner_text("#pix-title").replace("\xa0", " ") and not brcode_ok(pageA.input_value("input[aria-label='Pix copia e cola']"), "77.00", KEY, "GK MIDIAS"),
       "cliente: Confirmado sem recarregar e Pix do saldo (70%) direto na chave")
    ctxA.close()
    # a mesma transferência não confirma outro pedido
    sp.goto(STUDIO + "/pedidos"); sp.click(f"tr:has-text('{codeB}') a"); sp.wait_for_selector("h2:has-text('Conferir o Pix do sinal')")
    sp.get_by_label("Identificador da transação").fill(tid); sp.click("button:has-text('Confirmar pagamento recebido')")
    sp.wait_for_selector("p.error[role=alert]")
    ok("já confirmou um pagamento" in sp.inner_text("p.error[role=alert]"), "a mesma transferência não confirma dois pedidos")
    sp.goto(STUDIO + "/financeiro"); sp.wait_for_selector(f"text={codeA}")
    fin = sp.inner_text(".page")
    ok(f"Pix {tid.upper()}" in fin and "Aguardando conferência" in fin and "Mercado Pago" not in fin, "Financeiro: confirmado com identificador e comprovante aguardando conferência")
    sp.screenshot(path="pix-studio-financeiro.png", full_page=True)

    # ------------------------------------------------------------ prazo vencido: novo Pix
    print("\n== prazo vencido")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, extra_http_headers={"x-test-ip": "198.51.100.52"}); ctx.route("https://viacep.com.br/**", viacep)
    pg = ctx.new_page()
    book(pg, date.today() + timedelta(days=11), "Time Vence", "18:00", "(11) 98888-2003")
    pg.wait_for_url("**/pedido/GK-*", timeout=15000); code = re.search(r"/pedido/(GK-[A-Z0-9]+)", pg.url).group(1)
    pg.wait_for_selector("input[aria-label='Pix copia e cola']")
    sql(f"update public.events set hold_expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = '{code}')")
    sql(f"update public.payments set expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = '{code}')")
    sql("select public.expire_holds()")
    pg.reload(); pg.wait_for_selector("#retry-title")
    ok(pg.locator("input[aria-label='Pix copia e cola']").count() == 0, "vencido: Pix velho some e o horário é liberado")
    pg.click("button:has-text('Gerar novo Pix')"); pg.wait_for_selector("input[aria-label='Pix copia e cola']", timeout=15000)
    ok(sql(f"select status from public.orders where code = '{code}'") == "awaiting_deposit" and pg.input_value("input[aria-label='Pix copia e cola']").endswith(crc16(pg.input_value("input[aria-label='Pix copia e cola']")[:-4])),
       "novo Pix gerado e horário segurado de novo")
    ctx.close()

    # ------------------------------------------------------------ segurança
    print("\n== segurança")
    st, body = http("POST", API + "/functions/v1/payment-pix", {"code": codeA, "token": "a" * 48})
    ok(st == 410, f"função antiga do Mercado Pago desativada ({st})")
    st, body = http("GET", API + "/rest/v1/payments?select=pix_key,proof_path")
    ok(st in (401, 403) or json.loads(body) == [], "visitante não lê pagamentos")
    path = sql(f"select proof_path from public.payments p join public.orders o on o.id = p.order_id where o.code = '{codeA}' and p.kind = 'deposit'")
    st, body = http("GET", API + f"/storage/v1/object/comprovantes/{path}")
    ok(st >= 400, f"comprovante não é público ({st})")
    st, body = http("GET", API + f"/storage/v1/object/public/comprovantes/{path}")
    ok(st >= 400, f"bucket de comprovantes não é público ({st})")
    leaked = subprocess.run("grep -rlE 'service_role\"|sb_secret_[A-Za-z0-9]|mercadopago|payment-pix|TEST-0000' /tmp/site-e2e /tmp/admin-e2e", shell=True, capture_output=True, text=True).stdout.strip()
    ok(leaked == "", f"builds sem chave secreta e sem Mercado Pago {leaked}")
    sctx.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM (simulados: nenhum dinheiro foi movimentado)" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
