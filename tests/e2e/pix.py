"""Pix automático do sinal (Mercado Pago) e deslocamento configurável, do Studio ao pagamento confirmado.
As Edge Functions payment-pix e payment-webhook rodam de verdade (Deno), contra um dublê do Mercado Pago
(mp-teste.mjs) que responde como a API e envia o aviso assinado. Nenhum dinheiro é movimentado."""
import json, re, subprocess, sys, urllib.request
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
from sessao import login

SITE = "http://localhost:5177"
STUDIO = "http://localhost:5190"
MP = "http://localhost:54403"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def sql(q):
    r = subprocess.run(PSQL + ["-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ""

def http(url, data=None, headers=None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None, headers={"content-type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")

def mp_payments(code):
    return [p for p in http(MP + "/__lista")[1] if str(p.get("external_reference", "")).startswith(code + ":")]

def viacep(route):
    route.fulfill(content_type="application/json", body=json.dumps({"cep": "09820-700", "logradouro": "Rua Antônio Meneghetti", "bairro": "Parque Terra Nova II", "localidade": "São Bernardo do Campo", "uf": "SP"}))

def money(pg, sel=".quote-wrap"):
    return pg.inner_text(sel).replace("\xa0", " ")

def to_game_step(pg, day):
    pg.goto(SITE + "/agendar", wait_until="networkidle"); pg.wait_for_timeout(600)
    if day.month != date.today().month: pg.click("button[aria-label='Próximo mês']")
    pg.click(f"button.cal-day[aria-label^='{day.day} de {MONTHS[day.month - 1]}']")
    pg.click("button:has-text('Continuar')")
    pg.wait_for_selector("input.tp-input")

def game(pg, team, hora="15:00"):
    sport = pg.get_by_label("Esporte")
    if sport.evaluate("e => e.tagName") == "SELECT": sport.select_option(index=1)
    else: sport.fill("Futsal")
    pg.get_by_label("Horário do jogo").fill(hora.replace(":", ""))
    cat = pg.get_by_label("Categoria")
    if cat.evaluate("e => e.tagName") == "SELECT": cat.select_option(index=1)
    else: cat.fill("Sub-13")
    pg.get_by_label("Seu clube ou time").fill(team)
    pg.get_by_label("Campeonato").fill("Copa Pix")
    pg.get_by_label("Local do jogo").fill("Ginásio Central")

def service_and_athletes(pg):
    pg.locator("input[name=format]").first.check()
    pg.locator("label.choice:has-text('Vídeo do jogo') input").check()
    pg.click("button:has-text('Continuar')")
    pg.click("button[aria-label='Aumentar Quantidade de atletas']")

with sync_playwright() as p:
    b = p.chromium.launch()

    # ------------------------------------------------------------ Studio: responsável liga deslocamento (taxa fixa) e Pix automático
    sctx = b.new_context(viewport={"width": 1280, "height": 900}); login(sctx, "kaique")
    sp = sctx.new_page(); sp.on("pageerror", lambda e: errors.append(f"erro JS no Studio: {e}"))
    sp.goto(STUDIO + "/site/deslocamento"); sp.wait_for_selector("h1:has-text('Configurações de deslocamento')")
    ok(sp.locator("nav a:has-text('Configurações de deslocamento')").count() == 1, "Studio: item no menu do Gerenciar Site")
    ok("Desligado: o site não pede CEP" in sp.inner_text(".page"), "Studio: começa desligado e explica o efeito")
    sp.locator("label.check:has-text('Cobrar deslocamento') input").check()
    sp.get_by_label("CEP de origem").fill("09750000")
    ok(sp.input_value("input[placeholder='00000-000']") == "09750-000", "Studio: máscara do CEP de origem")
    sp.get_by_label("Como calcular").select_option("fixed")
    sp.get_by_label("Valor da taxa (R$)").fill("")
    sp.click("button:has-text('Salvar')")
    ok("Informe o valor da taxa fixa" in sp.inner_text(".page"), "Studio: taxa fixa exige valor (nada inventado)")
    sp.get_by_label("Valor da taxa (R$)").fill("50,00")
    sp.click("button:has-text('Salvar')"); sp.wait_for_selector("text=Vale para os próximos pedidos")
    ok(sql("select enabled::text || method || origin_cep || fixed_fee_cents from public.travel_settings") == "truefixed097500005000", "Studio: deslocamento salvo no banco")
    sp.screenshot(path="pix-studio-deslocamento.png", full_page=True)
    # por km mostra os parâmetros de distância
    sp.get_by_label("Como calcular").select_option("per_km")
    ok(sp.locator("text=Valor por km (R$)").count() == 1 and sp.locator("text=Valor da taxa (R$)").count() == 0, "Studio: método por km mostra os parâmetros de distância")
    sp.get_by_label("Como calcular").select_option("fixed")

    sp.goto(STUDIO + "/site/comercial"); sp.wait_for_selector("legend:has-text('Pix automático do sinal')")
    sp.get_by_label("Tempo para pagar o sinal (minutos)").fill("20")
    sp.locator("label.check:has-text('Gerar o Pix do sinal na hora') input").check()
    sp.click("button:has-text('Salvar')")
    ok("mínimo do Mercado Pago" in sp.inner_text(".page"), "Studio: prazo abaixo de 30 min recusado")
    sp.get_by_label("Tempo para pagar o sinal (minutos)").fill("30")
    sp.click("button:has-text('Salvar')"); sp.wait_for_selector("text=Salvo.")
    ok(sql("select pix_auto::text || pix_hold_minutes from public.settings") == "true30", "Studio: Pix automático ligado com 30 min")

    # operador vê, mas não altera
    octx = b.new_context(viewport={"width": 1280, "height": 900}); login(octx, "ana")
    op = octx.new_page(); op.goto(STUDIO + "/site/deslocamento"); op.wait_for_selector("h1:has-text('Configurações de deslocamento')")
    ok(op.locator("text=Só o responsável altera").count() == 1 and op.locator("button:has-text('Salvar')").count() == 0, "Studio: operador não altera deslocamento")
    octx.close()

    # ------------------------------------------------------------ cliente: CEP obrigatório, taxa no resumo, e-mail, Pix na hora
    for label, opts, day, phone, hora in (("desktop", {"viewport": {"width": 1280, "height": 900}}, date.today() + timedelta(days=9), "(11) 98888-1001", "15:00"),
                                          ("celular", {"viewport": {"width": 360, "height": 740}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2}, date.today() + timedelta(days=10), "(11) 98888-1002", "16:00")):
        print(f"\n== {label}")
        ctx = b.new_context(**opts, extra_http_headers={"x-test-ip": f"198.51.100.{40 if label == 'desktop' else 41}"})
        ctx.route("https://viacep.com.br/**", viacep)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
        to_game_step(pg, day)
        game(pg, f"Time Pix {label}", hora)
        pg.locator("input[autocomplete=street-address]").fill("Rua das Flores, 100 - Centro, São Bernardo do Campo/SP")
        pg.click("button:has-text('Continuar')")
        ok(pg.locator("text=Informe o CEP do local (8 números)").count() == 1, f"[{label}] deslocamento ligado: CEP obrigatório")
        pg.get_by_label("Número").fill("402")
        pg.get_by_label("CEP do local").fill("09820700")
        pg.wait_for_function("document.querySelector('input[autocomplete=street-address]').value.includes('Meneghetti')")
        ok(pg.locator(".travel").count() == 0, f"[{label}] taxa fixa: sem cálculo de distância")
        pg.click("button:has-text('Continuar')")
        service_and_athletes(pg)
        pg.wait_for_function("document.querySelector('.quote-wrap')?.innerText.includes('110,00')", timeout=20000)
        q = money(pg)
        ok("Deslocamento" in q and "R$ 50,00" in q and "R$ 110,00" in q and "R$ 33,00" in q and "R$ 77,00" in q,
           f"[{label}] resumo: R$ 60 + deslocamento R$ 50 = R$ 110; sinal R$ 33; saldo R$ 77")
        ok("guardado por 30 minutos" in q, f"[{label}] resumo explica o Pix na hora e o prazo")
        pg.click("button:has-text('Continuar')")
        pg.get_by_label("Seu nome").fill("Responsável Pix")
        pg.get_by_label("WhatsApp com DDD").fill(phone)
        pg.click("button:has-text('Continuar')")
        ok(pg.locator("text=Informe o e-mail: ele identifica o pagamento do Pix").count() == 1, f"[{label}] Pix automático: e-mail obrigatório")
        pg.get_by_label("E-mail").fill(f"pix-{label}@teste.com")
        pg.click("button:has-text('Continuar')")
        pg.locator(".accept input").check()
        pg.click("button:has-text('Enviar pedido')")
        pg.wait_for_url("**/pedido/GK-*", timeout=15000)
        code = re.search(r"/pedido/(GK-[A-Z0-9]+)", pg.url).group(1)
        pg.wait_for_selector("input[aria-label='Pix copia e cola']", timeout=20000)
        ok(pg.inner_text("#pix-title").replace("\xa0", " ") == "Pague o sinal por Pix: R$ 33,00", f"[{label}] {code}: vai direto ao Pix do sinal de R$ 33")
        pix = pg.input_value("input[aria-label='Pix copia e cola']")
        ok("mercadopago" in pix and "33.00" in pix, f"[{label}] código Pix dinâmico do Mercado Pago, com o valor exato")
        ok(pg.locator("svg[role=img][aria-label^='QR Code Pix']").count() == 1, f"[{label}] QR Code na página")
        left = pg.inner_text(".pay-left")
        ok(re.match(r"^(29|30|31):\d\d$", left) is not None and "Seu horário fica guardado até" in pg.inner_text(".pay-when"), f"[{label}] prazo e contagem regressiva ({left})")
        ok(pg.locator("button:has-text('paguei')").count() == 0, f"[{label}] não existe botão de 'já paguei'")
        ok(pg.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), f"[{label}] página do Pix sem rolagem lateral")
        st = sql(f"select o.status || '|' || e.status || '|' || p.status || '|' || (p.provider_payment_id is not null) || '|' || o.travel_cents || '|' || o.deposit_cents || '|' || o.balance_cents from public.orders o join public.events e on e.order_id = o.id join public.payments p on p.order_id = o.id where o.code = '{code}'")
        ok(st == "awaiting_deposit|hold|pending|true|5000|3300|7700", f"[{label}] banco: horário segurado, cobrança registrada, valores gravados ({st})")
        pg.screenshot(path=f"pix-pagamento-{label}.png", full_page=True)

        # recarregar não gera outro Pix
        pg.reload(); pg.wait_for_selector("input[aria-label='Pix copia e cola']")
        ok(pg.input_value("input[aria-label='Pix copia e cola']") == pix and len(mp_payments(code)) == 1, f"[{label}] recarregar reaproveita o mesmo Pix (1 cobrança no Mercado Pago)")
        mp = mp_payments(code)[0]
        ok(mp["enviado"]["payer"]["email"] == f"pix-{label}@teste.com" and mp["enviado"]["transaction_amount"] == 33 and mp["enviado"]["notification_url"].endswith("/functions/v1/payment-webhook"),
           f"[{label}] cobrança enviada com e-mail, valor e endereço do webhook")

        # aviso com assinatura errada não confirma
        st, body = http(f"{MP}/__assinatura-errada/{mp['id']}")
        ok(body["webhook"] == 401 and sql(f"select status from public.orders where code = '{code}'") == "awaiting_deposit", f"[{label}] webhook com assinatura errada recusado")
        # pagamento de verdade (no dublê): o Mercado Pago avisa e a página muda sozinha
        st, body = http(f"{MP}/__pagar/{mp['id']}")
        ok(body["webhook"] == 200 and body["resposta"]["result"] == "confirmed", f"[{label}] webhook assinado confirma o pagamento")
        pg.wait_for_selector("h1:has-text('Confirmado')", timeout=15000)
        ok(True, f"[{label}] página do pedido mudou para Confirmado sem recarregar")
        ok("saldo" in pg.inner_text("#pix-title") and "R$ 77,00" in pg.inner_text("#pix-title").replace("\xa0", " "), f"[{label}] depois do sinal mostra o saldo de R$ 77 (70%)")
        st = sql(f"select o.status || '|' || e.status || '|' || p.status || '|' || (p.confirmed_at is not null) from public.orders o join public.events e on e.order_id = o.id join public.payments p on p.order_id = o.id where o.code = '{code}' and p.kind = 'deposit'")
        ok(st == "confirmed|confirmed|confirmed|true", f"[{label}] banco: pedido, agenda e pagamento confirmados com data ({st})")
        st, body = http(f"{MP}/__pagar/{mp['id']}")
        ok(body["resposta"]["result"] in ("already_confirmed", "duplicate") and sql(f"select count(*) from public.payments where status = 'confirmed' and order_id = (select id from public.orders where code = '{code}')") == "1",
           f"[{label}] aviso repetido não paga duas vezes")
        pg.screenshot(path=f"pix-confirmado-{label}.png", full_page=True)
        if label == "desktop": paid_code, paid_mp = code, mp["id"]
        ctx.close()

    # ------------------------------------------------------------ Studio: pagamentos e pedido
    sp.goto(STUDIO + "/financeiro"); sp.wait_for_selector(f"text={paid_code}")
    fin = sp.inner_text(".page").replace("\xa0", " ")
    ok(f"Mercado Pago {paid_mp}" in fin and "Pago" in fin, "Studio Financeiro: pagamento pago, com identificador da transação")
    sp.get_by_label("Mostrar").select_option("pending")
    pays = sp.locator(".card:has(h2:has-text('Pagamentos'))")
    ok(pays.locator(f"tr:has-text('{paid_code}')").count() == 0 and "Nenhum pagamento nesta situação" in pays.inner_text(), "Studio Financeiro: filtro por situação")
    sp.screenshot(path="pix-studio-financeiro.png", full_page=True)
    sp.goto(STUDIO + "/pedidos"); sp.wait_for_selector(f"text={paid_code}")
    sp.click(f"tr:has-text('{paid_code}') a"); sp.wait_for_selector("h2:has-text('Pagamentos')")
    det = sp.inner_text(".page").replace("\xa0", " ")
    ok("Pix Mercado Pago" in det and f"transação {paid_mp}" in det and "pago em" in det, "Studio pedido: pagamento com via, data e transação")

    # ------------------------------------------------------------ prazo vencido: horário liberado, novo Pix
    print("\n== prazo vencido")
    ctx = b.new_context(viewport={"width": 390, "height": 844}, extra_http_headers={"x-test-ip": "198.51.100.42"}); ctx.route("https://viacep.com.br/**", viacep)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
    to_game_step(pg, date.today() + timedelta(days=11))
    game(pg, "Time Vence", "18:00"); pg.get_by_label("CEP do local").fill("09820700")
    pg.wait_for_function("document.querySelector('input[autocomplete=street-address]').value.includes('Meneghetti')")
    pg.click("button:has-text('Continuar')"); service_and_athletes(pg); pg.click("button:has-text('Continuar')")
    pg.get_by_label("Seu nome").fill("Responsável Vence"); pg.get_by_label("WhatsApp com DDD").fill("(11) 98888-1003"); pg.get_by_label("E-mail").fill("vence@teste.com")
    pg.click("button:has-text('Continuar')"); pg.locator(".accept input").check(); pg.click("button:has-text('Enviar pedido')")
    pg.wait_for_url("**/pedido/GK-*", timeout=15000); code = re.search(r"/pedido/(GK-[A-Z0-9]+)", pg.url).group(1)
    pg.wait_for_selector("input[aria-label='Pix copia e cola']", timeout=20000)
    first = pg.input_value("input[aria-label='Pix copia e cola']")
    # 30 minutos depois (simulado no relógio do banco): a limpeza automática libera o horário
    sql(f"update public.events set hold_expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = '{code}')")
    sql(f"update public.payments set expires_at = now() - interval '1 minute' where order_id = (select id from public.orders where code = '{code}')")
    sql("select public.expire_holds()")
    ok(sql(f"select o.status || '|' || e.status || '|' || p.status from public.orders o join public.events e on e.order_id = o.id join public.payments p on p.order_id = o.id where o.code = '{code}'") == "requested|cancelled|expired",
       "vencido: pedido volta a aguardar, horário liberado, Pix vencido")
    pg.reload(); pg.wait_for_selector("#retry-title")
    ok("O prazo do Pix acabou" in pg.inner_text("#retry-title") and pg.locator("input[aria-label='Pix copia e cola']").count() == 0, "página mostra que o prazo acabou e esconde o Pix velho")
    pg.click("button:has-text('Gerar novo Pix')")
    pg.wait_for_selector("input[aria-label='Pix copia e cola']", timeout=20000)
    second = pg.input_value("input[aria-label='Pix copia e cola']")
    ok(second != first and len(mp_payments(code)) == 2 and sql(f"select status from public.orders where code = '{code}'") == "awaiting_deposit", "novo Pix gerado e horário segurado de novo")
    ok(pg.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"), "celular: sem rolagem lateral")
    pg.screenshot(path="pix-vencido-novo.png", full_page=True)
    # o Pix velho (vencido) não aparece; se o Mercado Pago avisar o vencimento, a cobrança pendente atual não é afetada
    http(f"{MP}/__vencer/{mp_payments(code)[0]['id']}")
    ok(sql(f"select count(*) from public.payments where status = 'pending' and order_id = (select id from public.orders where code = '{code}')") == "1", "aviso de Pix vencido não mexe na cobrança nova")
    ctx.close()

    # ------------------------------------------------------------ desligados: fluxo antigo, sem CEP obrigatório e sem deslocamento
    print("\n== deslocamento e Pix automático desligados")
    sp.goto(STUDIO + "/site/deslocamento"); sp.wait_for_selector("h1:has-text('Configurações de deslocamento')")
    sp.locator("label.check:has-text('Cobrar deslocamento') input").uncheck(); sp.click("button:has-text('Salvar')"); sp.wait_for_selector("text=Vale para os próximos pedidos")
    sql("update public.settings set pix_auto = false")
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, extra_http_headers={"x-test-ip": "198.51.100.43"})
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
    to_game_step(pg, date.today() + timedelta(days=12))
    game(pg, "Time Sem Taxa", "09:00")
    pg.locator("input[autocomplete=street-address]").fill("Rua das Flores, 100 - Centro, São Bernardo do Campo/SP")
    pg.click("button:has-text('Continuar')")
    ok(pg.locator("text=Informe o CEP").count() == 0 and pg.locator("input[name=format]").count() > 0, "desligado: segue sem CEP")
    service_and_athletes(pg)
    pg.wait_for_function("document.querySelector('.quote-wrap')?.innerText.includes('60,00')", timeout=20000)
    q = money(pg)
    ok("Deslocamento" not in q and "R$ 18,00" in q and "R$ 42,00" in q, "desligado: resumo só com os serviços (R$ 60; sinal R$ 18; saldo R$ 42)")
    ok("depois que a GK confirma a data" in q, "Pix automático desligado: texto do fluxo com aprovação")
    pg.click("button:has-text('Continuar')")
    pg.get_by_label("Seu nome").fill("Responsável Sem Taxa"); pg.get_by_label("WhatsApp com DDD").fill("(11) 98888-1004")
    pg.click("button:has-text('Continuar')"); pg.locator(".accept input").check(); pg.click("button:has-text('Enviar pedido')")
    pg.wait_for_selector("h1:has-text('Pedido enviado')", timeout=15000)
    code = re.search(r"GK-[A-Z0-9]{6}", pg.inner_text(".book-done")).group(0)
    ok(sql(f"select status || '|' || travel_cents || '|' || travel_rule from public.orders where code = '{code}'") == "requested|0|desativado", "desligado: pedido aguarda a equipe, sem taxa")
    ok(sql(f"select travel_cents from public.orders where code = '{paid_code}'") == "5000", "pedido antigo continua com o deslocamento da época")
    ctx.close()

    # ------------------------------------------------------------ segurança
    print("\n== segurança")
    st, body = http("http://localhost:54400/rest/v1/rpc/prepare_deposit_pix", {"order_code": paid_code, "token": "x" * 48})
    ok(st in (401, 403), f"visitante não chama a função interna do Pix ({st})")
    st, body = http("http://localhost:54400/functions/v1/payment-pix", {"code": paid_code, "token": "a" * 48})
    ok(st == 409 and "não encontrado" in body["error"], "payment-pix com link errado não gera nada")
    st, body = http("http://localhost:54400/functions/v1/payment-webhook?data.id=1&type=payment", {"type": "payment", "data": {"id": "1"}})
    ok(st == 401, "webhook sem assinatura recusado")
    leaked = subprocess.run("grep -rlE 'TEST-0000|MERCADOPAGO_ACCESS|segredo-de-teste|service_role' /tmp/site-e2e /tmp/admin-e2e", shell=True, capture_output=True, text=True).stdout.strip()
    ok(leaked == "", f"nenhuma credencial do Mercado Pago nos builds {leaked}")
    sctx.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
