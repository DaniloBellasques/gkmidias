"""GK Studio: ações do pedido pela tela, contra o banco real das migrações (substitui os testes com Supabase simulado).
Aprovar a data, confirmar o Pix do sinal, novo link do cliente, cancelar, e as telas de agenda, clientes e financeiro."""
import json, subprocess, sys, urllib.request
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
from sessao import login

STUDIO, SITE, API = "http://localhost:5190", "http://localhost:5177", "http://localhost:54400"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def sql(q):
    r = subprocess.run(PSQL + ["-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()

def order(team, phone, days, hour):
    vid = sql("select id from catalog_items where slug = 'video-do-jogo'")
    payload = {"date": (date.today() + timedelta(days=days)).isoformat(), "format": "package", "athletes": 1, "acceptTerms": True,
               "game": {"sport": "Futsal", "category": "Sub-13", "team": team, "championship": "Copa", "venueName": "Ginásio", "address": "Rua do Teste, 10 - Centro", "startTime": hour},
               "cart": [{"itemId": vid, "quantity": 1, "athletes": 1}], "contact": {"name": f"Resp {team}", "whatsapp": phone}}
    req = urllib.request.Request(f"{API}/rest/v1/rpc/create_booking_request", data=json.dumps({"payload": payload}).encode(),
                                 headers={"content-type": "application/json", "apikey": "teste", "x-test-ip": f"192.0.2.{days}"})
    r = json.loads(urllib.request.urlopen(req).read())
    oid = sql(f"select id from orders where code = '{r['code']}'")
    sql(f"update orders set travel_status = 'ok' where id = '{oid}'")  # sem chave de rotas, a equipe confere o deslocamento
    return r["code"], oid

a_code, a_id = order("Time Aprovado", "11911112222", 9, "16:00")
c_code, c_id = order("Time Cancelado", "11933334444", 11, "10:00")

with sync_playwright() as p:
    b = p.chromium.launch()
    for w in (1280, 390):
        print(f"\n== {w}px")
        ctx = b.new_context(viewport={"width": w, "height": 900}); login(ctx, "kaique")
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))
        pg.goto(STUDIO + "/pedidos"); pg.wait_for_selector(f"text={a_code}")
        ok(pg.locator(f"tr:has-text('{a_code}')").count() == 1 and (w != 1280 or pg.locator(f"tr:has-text('{c_code}')").count() == 1), f"[{w}] pedidos do site aparecem na lista do Studio")
        if w == 1280:
            pg.click(f"tr:has-text('{a_code}') a"); pg.wait_for_selector("h2:has-text('Aprovar a data')")
            pg.locator("label.check:has-text('Kaique') input").check()
            pg.click("button:has-text('Aprovar e reservar a data')")
            pg.wait_for_selector("h2:has-text('Confirmar sinal recebido')", timeout=10000)
            ok(sql(f"select status from orders where id = '{a_id}'") == "awaiting_deposit", "aprovar a data reserva a agenda e pede o sinal")
            pg.fill("label:has-text('Como foi conferido') input", "Pix conferido no extrato (teste)")
            pg.click("button:has-text('Confirmar sinal recebido')")
            pg.wait_for_selector("h2:has-text('Confirmar saldo recebido')", timeout=10000)
            ok(sql(f"select status from orders where id = '{a_id}'") == "confirmed", "confirmar o Pix do sinal confirma o pedido")
            old = sql(f"select access_token_hash from orders where id = '{a_id}'")
            pg.click("button:has-text('Gerar link do pedido')")
            pg.wait_for_selector("input[aria-label='Link do pedido']", timeout=8000)
            link = pg.input_value("input[aria-label='Link do pedido']")
            ok(sql(f"select access_token_hash from orders where id = '{a_id}'") != old, "novo link do cliente invalida o anterior")
            s = b.new_page(); s.goto(link.replace("https://gk-midias.netlify.app", SITE).replace("http://localhost:5177", SITE)); s.wait_for_selector("#pix-title", timeout=10000)
            ok("saldo" in s.inner_text("#pix-title"), "o link novo abre o pedido no site (saldo a pagar)")
            s.close()

            pg.goto(STUDIO + f"/pedidos/{c_id}"); pg.wait_for_selector("h2:has-text('Aprovar a data')")
            pg.click("button:has-text('Cancelar pedido')")
            pg.locator("label.check:has-text('O cliente') input").check()
            pg.fill("label:has-text('Motivo') input", "Cliente desistiu do jogo (teste)")
            pg.click("button:has-text('Confirmar cancelamento')")
            pg.wait_for_timeout(1200)
            ok(sql(f"select status from orders where id = '{c_id}'") == "cancelled", "cancelamento pelo Studio")
            ok("Cliente desistiu" in pg.inner_text(".page"), "motivo no histórico do pedido")

        pg.goto(STUDIO + "/agenda"); pg.wait_for_selector("h1:has-text('Agenda')")
        pg.wait_for_selector(f".agenda-item:has-text('{a_code}')", timeout=8000)
        ok("16:00" in pg.inner_text(f".agenda-item:has-text('{a_code}')"), f"[{w}] agenda mostra o pedido confirmado às 16:00")
        pg.goto(STUDIO + "/clientes"); pg.wait_for_selector("h1:has-text('Clientes')")
        pg.wait_for_selector("tr:has-text('Resp Time Aprovado')", timeout=8000)
        ok(pg.locator("tr:has-text('Resp Time Aprovado')").count() == 1, f"[{w}] cliente cadastrado automaticamente")
        pg.goto(STUDIO + "/financeiro"); pg.wait_for_selector("h2:has-text('Recebido no mês')")
        pg.wait_for_selector("td:has-text('Sinal')", timeout=8000)
        fin = pg.inner_text(".page").replace("\xa0", " ")
        ok("R$ 18,00" in fin, f"[{w}] financeiro mostra o sinal recebido (R$ 18,00)")
        ctx.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
