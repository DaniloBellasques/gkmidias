"""Contratação completa, da Home ao pedido na visão da equipe (GK Studio), contra o banco real das migrações.
Site: build com VITE_SUPABASE_URL=http://localhost:54400 (ponte.mjs), preview na porta 5177.
Externo simulado só o ViaCEP (a rede do ambiente de teste não alcança a internet)."""
import json, re, subprocess, sys
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
from sessao import login

BASE = "http://localhost:5177"
STUDIO = "http://localhost:5190"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
STAFF = "set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';"

def sql(q, staff=False):
    r = subprocess.run(PSQL + ["-c", (STAFF if staff else "") + q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip().splitlines()[-1] if r.stdout.strip() else ""

errors = []
def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def viacep(route):
    route.fulfill(content_type="application/json", body=json.dumps({"cep": "09820-700", "logradouro": "Rua Antônio Meneghetti", "bairro": "Parque Terra Nova II", "localidade": "São Bernardo do Campo", "uf": "SP"}))

with sync_playwright() as p:
    b = p.chromium.launch()
    for vw, label in ((1280, "desktop"), (390, "celular")):
        ctx = b.new_context(viewport={"width": vw, "height": 900 if vw > 500 else 844}, extra_http_headers={"x-test-ip": f"198.51.100.{vw % 250}"})
        ctx.route("https://viacep.com.br/**", viacep)
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
        pg.goto(BASE + "/"); pg.wait_for_selector(".hero2-title")
        pg.locator(".hero2 a:has-text('Solicitar orçamento')").click()
        pg.wait_for_url("**/agendar")

        # 1. data: primeiro dia disponível
        pg.wait_for_selector(".cal-day.is-free:not([disabled]), .cal-day.is-available:not([disabled]), .cal-day:not([disabled])")
        days = pg.locator(".cal-day:not([disabled])")
        days.nth(min(5 if label == "desktop" else 8, days.count() - 1)).click()
        pg.click("button:has-text('Continuar')")

        # 2. dados do jogo, com CEP
        sport = pg.get_by_label("Esporte")
        if sport.evaluate("e => e.tagName") == "SELECT": sport.select_option(index=1)
        else: sport.fill("Futsal")
        # horário pelo seletor próprio: atalho rápido no computador, digitação no celular
        if label == "desktop":
            pg.click("button[aria-label='Escolher horário']")
            pg.click(".tp-chip:has-text('15:00')") if pg.locator(".tp-chip:has-text('15:00')").count() else pg.click(".tp-chip:has-text('14:00')")
        else:
            pg.get_by_label("Horário do jogo").fill("1500")
        hora = pg.input_value("input.tp-input")
        cat = pg.get_by_label("Categoria")
        if cat.evaluate("e => e.tagName") == "SELECT": cat.select_option(index=1)
        else: cat.fill("Sub-13")
        pg.get_by_label("Seu clube ou time").fill(f"Time Teste {label}")
        pg.get_by_label("Adversário (se houver)").fill("Rival FC")
        pg.get_by_label("Campeonato").fill("Copa ABC")
        pg.get_by_label("Local do jogo").fill("Ginásio Poliesportivo")
        pg.get_by_label("Número").fill("402")
        pg.get_by_label("CEP do local").fill("09820700")
        pg.wait_for_function("document.querySelector('input[autocomplete=street-address]').value.includes('Meneghetti')")
        addr = pg.input_value("input[autocomplete=street-address]")
        ok(addr == "Rua Antônio Meneghetti, 402 - Parque Terra Nova II, São Bernardo do Campo/SP, CEP 09820-700", f"[{label}] CEP preencheu o endereço: {addr}")
        pg.click("button:has-text('Continuar')")

        # 3. serviço, partidas e adicional
        pg.locator("input[name=format]").first.check()
        pg.locator("label.choice:has-text('Vídeo do jogo') input").check()
        pg.wait_for_selector("text=Quantas partidas?")
        pg.click("button[aria-label='Aumentar Quantidade de partidas']")
        ok(pg.input_value("input[aria-label='Quantidade de partidas']") == "2", f"[{label}] 2 partidas")
        pg.locator("label.choice:has-text('Gravação com câmera profissional') input").check()
        n_campos = pg.locator("text=Quantas partidas?").count()
        ok(n_campos == 1, f"[{label}] campo de partidas aparece uma vez só")
        pg.click("button:has-text('Continuar')")

        # 4. atletas com camisa
        pg.click("button[aria-label='Aumentar Quantidade de atletas']")
        pg.click("button:has-text('Adicionar atleta')")
        pg.fill("input[aria-label='Nome do atleta 1']", "João Atleta")
        pg.fill("input[aria-label='Número da camisa do atleta 1']", "10")
        pg.wait_for_function("document.querySelector('.quote-wrap')?.innerText.includes('200,00')", timeout=20000)
        panel = pg.inner_text(".quote-wrap").replace("\xa0", " ")
        ok("R$ 200,00" in panel and "R$ 60,00" in panel, f"[{label}] orçamento do servidor: 2 × (60 + 40) = R$ 200, sinal R$ 60")
        pg.click("button:has-text('Continuar')")

        # 5. contato
        pg.get_by_label("Seu nome").fill("Maria Responsável")
        pg.get_by_label("WhatsApp com DDD").fill(f"(11) 9{vw:04d}-1234")
        pg.click("button:has-text('Continuar')")

        # 6. revisão: sem aceite não envia
        pg.click("button:has-text('Enviar pedido')")
        ok(pg.is_visible("text=Para enviar, aceite os termos"), f"[{label}] exige aceite dos termos")
        pg.locator(".accept input").check()
        pg.click("button:has-text('Enviar pedido')")
        pg.wait_for_selector("a[href*='/pedido/']", timeout=15000)
        href = pg.get_attribute("a[href*='/pedido/']", "href")
        code = re.search(r"/pedido/(GK-[A-Z0-9]+)", href).group(1)
        ok(True, f"[{label}] pedido enviado: {code}")
        pg.screenshot(path=f"contratacao-enviado-{label}.png", full_page=True)

        # visão da equipe (GK Studio): com login da equipe e RLS
        row = sql(f"select json_build_object('total', total_cents, 'sinal', deposit_cents, 'dur', duration_minutes, 'status', status, 'termos', terms_version is not null) from public.orders where code = '{code}'", staff=True)
        o = json.loads(row)
        ok(o == {"total": 20000, "sinal": 6000, "dur": 240, "status": "requested", "termos": True}, f"[{label}] pedido aparece para a equipe: {o}")
        ok(sql(f"select to_char(start_time, 'HH24:MI') from public.orders where code = '{code}'") == hora, f"[{label}] horário gravado no banco: {hora}")

        # GK Studio de verdade (login da equipe, mesmo banco): localizar o pedido e conferir os dados
        sctx = b.new_context(viewport={"width": vw, "height": 900}); login(sctx, "kaique")
        sp = sctx.new_page(); sp.on("pageerror", lambda e: errors.append(f"erro JS no Studio: {e}"))
        sp.goto(STUDIO + "/pedidos"); sp.wait_for_selector(f"text={code}", timeout=10000)
        sp.click(f"tr:has-text('{code}') a"); sp.wait_for_selector("h2:has-text('Jogo')")
        det = sp.inner_text(".page").replace("\xa0", " ")
        for want, what in ((hora, "horário do jogo"), ("Período reservado", "período reservado"), ("2 × unidade", "2 partidas"), ("João Atleta · camisa 10", "atleta e camisa"),
                           ("CEP 09820-700", "CEP e endereço"), ("R$ 200,00", "total"), ("R$ 60,00", "sinal"), ("Maria Responsável", "cliente"), ("Aceitos em", "termos aceitos")):
            ok(want in det, f"[{label}] Studio mostra {what}")
        sp.screenshot(path=f"contratacao-studio-{label}.png", full_page=True)
        sctx.close()
        ok(sql(f"select count(*) from public.order_athletes oa join public.athletes a on a.id = oa.athlete_id join public.orders o on o.id = oa.order_id where o.code = '{code}' and a.jersey_number = '10'", staff=True) == "1", f"[{label}] atleta com camisa 10 ligado ao pedido")
        ok(sql(f"select count(*) from public.orders where code = '{code}'") in ("1",), "superusuário confere")
        anon = subprocess.run(PSQL + ["-c", f"set role anon; select count(*) from public.orders where code = '{code}'"], capture_output=True, text=True)
        ok(anon.returncode != 0 or anon.stdout.strip().endswith("0"), f"[{label}] visitante não lê a tabela de pedidos")

        # Studio aprova a data -> cliente vê o Pix do sinal
        sql(f"update public.orders set travel_status = 'ok' where code = '{code}'")  # deslocamento sem chave do ORS: a equipe confere
        sql(f"select public.approve_order_date((select id from public.orders where code = '{code}'), array['bbbbbbbb-0000-4000-8000-000000000001'::uuid])", staff=True)
        pg.goto(BASE + href); pg.wait_for_selector("#pix-title")
        ok(pg.inner_text("#pix-title").replace("\xa0", " ") == "Pague o sinal por Pix: R$ 60,00", f"[{label}] Pix do sinal de R$ 60 na página do pedido")
        pix = pg.input_value("input[aria-label='Pix copia e cola']")
        ok(pg.locator("svg[role=img][aria-label^='QR Code Pix']").count() == 1, f"[{label}] QR Code do Pix na página do pedido")
        ok("540560.00" in pix and code.replace("-", "") in pix, f"[{label}] código Pix com valor e pedido")

        # Studio confirma o Pix -> pedido confirmado, saldo no dia do jogo
        sql(f"select public.register_manual_payment((select id from public.orders where code = '{code}'), 'deposit', 6000, 'Pix conferido no extrato (teste)')", staff=True)
        pg.reload(); pg.wait_for_selector("#pix-title")
        ok("saldo" in pg.inner_text("#pix-title") and "R$ 140,00" in pg.inner_text("#pix-title").replace("\xa0", " "), f"[{label}] após o sinal, mostra o saldo de R$ 140")
        dup = subprocess.run(PSQL + ["-c", STAFF + f"select public.register_manual_payment((select id from public.orders where code = '{code}'), 'deposit', 6000, 'clique duplo')"], capture_output=True, text=True)
        ok(dup.returncode != 0 and "já foi confirmado" in dup.stderr, f"[{label}] sinal não é cobrado duas vezes")
        pg.screenshot(path=f"contratacao-pedido-{label}.png", full_page=True)
        ctx.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
