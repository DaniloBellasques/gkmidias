"""Teste D do briefing: o novo seletor de horário do jogo.
Digitação com máscara, horas e minutos no painel, atalhos, 00:00 e 23:59, horário inválido, teclado, celular,
gravação no banco, exibição no GK Studio e na agenda, e conflito de horário recusado pelo servidor."""
import json, subprocess, sys
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
from sessao import login

SITE, STUDIO = "http://localhost:5177", "http://localhost:5190"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def sql(q):
    r = subprocess.run(PSQL + ["-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()

def to_game_step(pg, day):
    pg.goto(SITE + "/agendar", wait_until="networkidle"); pg.wait_for_timeout(600)
    if day.month != date.today().month: pg.click("button[aria-label='Próximo mês']")
    pg.click(f"button.cal-day[aria-label^='{day.day} de {MONTHS[day.month - 1]}']")
    pg.click("button:has-text('Continuar')")
    pg.wait_for_selector("input.tp-input")

def finish_order(pg, team, phone):
    sport = pg.get_by_label("Esporte")
    if sport.evaluate("e => e.tagName") == "SELECT": sport.select_option(index=1)
    else: sport.fill("Futsal")
    cat = pg.get_by_label("Categoria")
    if cat.evaluate("e => e.tagName") == "SELECT": cat.select_option(index=1)
    else: cat.fill("Sub-13")
    pg.get_by_label("Seu clube ou time").fill(team)
    pg.get_by_label("Campeonato").fill("Copa Horário")
    pg.get_by_label("Local do jogo").fill("Ginásio Central")
    pg.locator("input[autocomplete=street-address]").fill("Rua das Flores, 100 - Centro, São Bernardo do Campo/SP")
    pg.click("button:has-text('Continuar')")
    pg.locator("input[name=format]").first.check()
    pg.locator("label.choice:has-text('Vídeo do jogo') input").check()
    pg.click("button:has-text('Continuar')")
    pg.click("button[aria-label='Aumentar Quantidade de atletas']")
    pg.click("button:has-text('Continuar')")
    pg.get_by_label("Seu nome").fill("Responsável Horário")
    pg.get_by_label("WhatsApp com DDD").fill(phone)
    pg.click("button:has-text('Continuar')")
    pg.locator(".accept input").check()
    pg.click("button:has-text('Enviar pedido')")

with sync_playwright() as p:
    b = p.chromium.launch()
    for label, opts in (("desktop", {"viewport": {"width": 1280, "height": 900}}),
                        ("celular", {"viewport": {"width": 360, "height": 740}, "is_mobile": True, "has_touch": True, "device_scale_factor": 2})):
        print(f"\n== {label}")
        ctx = b.new_context(**opts, extra_http_headers={"x-test-ip": f"198.51.100.{20 if label == 'desktop' else 21}"})
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
        to_game_step(pg, date.today() + timedelta(days=6))
        inp = pg.locator("input.tp-input")
        ok(inp.input_value() == "", f"[{label}] campo começa vazio (nada preenchido sozinho)")
        ok(inp.get_attribute("inputmode") == "numeric", f"[{label}] teclado numérico no celular")
        ok(pg.locator("input[type=time]").count() == 0, f"[{label}] sem o seletor nativo do navegador")

        inp.fill(""); inp.type("1930"); ok(inp.input_value() == "19:30", f"[{label}] digitação com máscara: 1930 → 19:30")
        inp.fill(""); inp.type("2599"); inp.blur()
        ok(pg.locator(".tp .error").count() == 1 and "Horário inválido" in pg.inner_text(".tp .error") and inp.get_attribute("aria-invalid") == "true",
           f"[{label}] horário inválido (25:99) mostra mensagem")
        inp.fill(""); inp.type("7"); inp.blur(); ok(inp.input_value() == "07:00", f"[{label}] só a hora (7) vira 07:00")

        # painel: teclado
        pg.click("button.tp-toggle")
        panel = pg.locator(".tp-panel"); panel.wait_for()
        box = panel.bounding_box(); vw = opts["viewport"]["width"]
        ok(box["x"] >= 0 and box["x"] + box["width"] <= vw, f"[{label}] painel dentro da tela ({box['x']:.0f}–{box['x'] + box['width']:.0f} de {vw})")
        ok(pg.evaluate("document.activeElement.getAttribute('aria-label')") == "Horas", f"[{label}] foco vai para as horas")
        pg.keyboard.press("Home"); pg.keyboard.press("Tab"); pg.keyboard.press("Home"); pg.keyboard.press("Enter")
        ok(inp.input_value() == "00:00" and not panel.is_visible(), f"[{label}] teclado: 00:00 e o painel fecha ao confirmar")
        pg.click("button.tp-toggle"); pg.keyboard.press("End"); pg.keyboard.press("Tab"); pg.keyboard.press("End")
        ok(pg.inner_text(".tp-panel .btn-primary") == "Confirmar 23:59", f"[{label}] teclado: 23:59 no botão de confirmação")
        pg.click(".tp-panel .btn-primary"); ok(inp.input_value() == "23:59", f"[{label}] 23:59 aceito")
        # painel: botões de horas e minutos
        pg.click("button.tp-toggle")
        pg.click("button[aria-label='Diminuir horas']"); pg.click("button[aria-label='Diminuir horas']")
        pg.click("button[aria-label='Aumentar minutos']")
        ok(pg.inner_text(".tp-panel .btn-primary") == "Confirmar 21:04", f"[{label}] botões: 23:59 − 2 h + 5 min = 21:04")
        pg.keyboard.press("Escape")
        ok(not panel.is_visible() and inp.input_value() == "23:59", f"[{label}] Esc fecha sem mudar o horário")
        ok(pg.evaluate("document.activeElement.classList.contains('tp-toggle')"), f"[{label}] foco volta ao botão do relógio")
        pg.click("button.tp-toggle"); pg.mouse.click(5, 5)
        ok(not panel.is_visible(), f"[{label}] clicar fora fecha")
        # atalho
        pg.click("button.tp-toggle"); pg.click(".tp-chip:text-is('19:30')")
        ok(inp.input_value() == "19:30" and not panel.is_visible(), f"[{label}] atalho 19:30 preenche e fecha")
        ok(pg.locator(".tp-chip").count() == 0, f"[{label}] painel fechado")
        pg.screenshot(path=f"horario-{label}.png")
        pg.click("button.tp-toggle"); pg.wait_for_timeout(250); pg.screenshot(path=f"horario-painel-{label}.png"); pg.keyboard.press("Escape")
        ctx.close()

    # ------------------------------------------------------------------ gravação, Studio e agenda
    print("\n== banco, Studio e agenda")
    day = date.today() + timedelta(days=12)
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, extra_http_headers={"x-test-ip": "198.51.100.30"})
    pg = ctx.new_page()
    to_game_step(pg, day)
    pg.click("button.tp-toggle"); pg.click(".tp-chip:text-is('19:30')")
    finish_order(pg, "Time do Horário", "(11) 98888-1930")
    pg.wait_for_selector("a[href*='/pedido/']", timeout=15000)
    code = pg.get_attribute("a[href*='/pedido/']", "href").split("/pedido/")[1].split("?")[0].split("#")[0]
    row = json.loads(sql(f"select row_to_json(t) from (select to_char(start_time,'HH24:MI') as h, event_date::text as d, duration_minutes as dur, id from orders where code = '{code}') t"))
    ok(row["h"] == "19:30" and row["d"] == day.isoformat(), f"horário gravado no banco: {row['d']} {row['h']}")
    period = sql(f"select tstzrange(((event_date + start_time)::timestamp at time zone 'America/Sao_Paulo'), ((event_date + start_time)::timestamp at time zone 'America/Sao_Paulo') + make_interval(mins => duration_minutes))::text from orders where code = '{code}'")
    ok("22:30:00+00" in period, f"19:30 de Brasília = 22:30 UTC no banco: {period}")
    sql("update orders set travel_status = 'ok' where code = '%s'" % code)
    sql("set role authenticated; set request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001'; select approve_order_date('%s', array['bbbbbbbb-0000-4000-8000-000000000001'::uuid])" % row["id"])
    sctx = b.new_context(viewport={"width": 1280, "height": 900}); login(sctx, "kaique"); sp = sctx.new_page()
    sp.goto(STUDIO + f"/pedidos/{row['id']}"); sp.wait_for_selector("h2:has-text('Jogo')")
    det = sp.inner_text(".page")
    ok("19:30" in det and "Período reservado" in det and "19:30 às 21:30" in det, "Studio mostra o horário do jogo e o período reservado")
    sp.goto(STUDIO + "/agenda"); sp.wait_for_selector("h1:has-text('Agenda')")
    if day > date.today() + timedelta(days=55): sp.click("button:has-text('Depois')")
    sp.wait_for_selector(f".agenda-item:has-text('{code}')", timeout=8000)
    ag = sp.inner_text(f".agenda-item:has-text('{code}')")
    ok("19:30" in ag and "reservado 19:30–21:30" in ag, f"agenda do Studio: {ag.splitlines()[:2]}")
    sctx.close()

    # conflito: a equipe inteira já ocupada nesse horário
    cday = date.today() + timedelta(days=16)
    staff = int(sql("select count(*) from staff where active"))
    for i in range(staff):
        sql(f"insert into events (title, status, period) values ('Ocupado {i}', 'confirmed', tstzrange('{cday} 19:00 America/Sao_Paulo', '{cday} 23:00 America/Sao_Paulo'))")
    to_game_step(pg, cday)
    pg.locator("input.tp-input").fill("2000")
    finish_order(pg, "Time Conflito", "(11) 97777-2000")
    pg.wait_for_selector("text=Esse horário já está reservado", timeout=10000)
    ok(True, "horário ocupado pela equipe inteira é recusado com mensagem clara")
    ok(sql("select count(*) from orders where team = 'Time Conflito'") == "0", "pedido em conflito não foi gravado")
    pg.click("button:has-text('Voltar')"); pg.click("button:has-text('Voltar')"); pg.click("button:has-text('Voltar')"); pg.click("button:has-text('Voltar')")
    pg.locator("input.tp-input").fill("0900")
    pg.click("button:has-text('Continuar')"); pg.click("button:has-text('Continuar')"); pg.click("button:has-text('Continuar')"); pg.click("button:has-text('Continuar')")
    pg.click("button:has-text('Enviar pedido')")
    pg.wait_for_selector("a[href*='/pedido/']", timeout=15000)
    ok(sql("select to_char(start_time,'HH24:MI') from orders where team = 'Time Conflito'") == "09:00", "mesmo dia, outro horário livre: pedido aceito às 09:00")
    ctx.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
