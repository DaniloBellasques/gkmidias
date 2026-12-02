"""Teste das telas de Pedidos e Configurações do GK Admin contra o Supabase simulado.

Reaproveita o simulador de painel_simulado.py (mesmas instruções de build e preview, porta 5190)
e acrescenta as funções do banco usadas aqui, com as mesmas regras de supabase/migrations.
As regras de verdade são testadas em supabase/tests; aqui o foco é a tela.
"""
import json, os, re, sys, time
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
exec(open(os.path.join(HERE, "painel_simulado.py"), encoding="utf-8").read().split("errors = []")[0])

BR = timezone(timedelta(hours=-3))
game = datetime.now(BR) + timedelta(days=10)
DB["orders"] = [{
    "id": "o1", "code": "GK-AB12CD", "status": "requested", "format": "package", "sport": "Futsal", "category": "Sub-11",
    "team": "Time A", "opponent": "Time B", "championship": "Copa ABC", "venue_name": "Ginásio", "address": "Rua do Jogo, 10",
    "event_date": game.strftime("%Y-%m-%d"), "start_time": "15:00:00", "athletes_count": 1, "travel_status": "ok",
    "items_subtotal_cents": 10000, "discount_cents": 0, "travel_cents": 0, "total_cents": 10000, "deposit_cents": 3000,
    "balance_cents": 7000, "customer_notes": None, "terms_version": "2026-12-02", "terms_accepted_at": now(), "created_at": now(),
    "customer_id": "c1",
}]
DB["customers"] = [{"id": "c1", "name": "Maria Cliente", "whatsapp": "11900000099", "email": None}]
DB["order_items"] = [{"order_id": "o1", "name": "Vídeo do jogo", "detail": "valor fixo", "amount_cents": 6000, "parent_id": None, "sort": 1},
                     {"order_id": "o1", "name": "Gravação com câmera profissional", "detail": "valor fixo", "amount_cents": 4000, "parent_id": "x", "sort": 2}]
DB["payments"] = []
DB["order_status_history"] = [{"id": 1, "order_id": "o1", "to_status": "requested", "note": "Solicitação enviada pelo site", "changed_at": now()}]
DB["staff"] = [{"id": "s1", "name": "Kaique", "active": True, "role": "owner", "user_id": SESSION["user"]["id"]}]
DB["settings"] = [{"id": True, "whatsapp": "11932191997", "email": None, "instagram": "gk.midias", "banlek_url": None, "pix_key": None,
                   "pix_receiver_name": None, "pix_city": None, "cancel_refund_hours": 24, "deposit_link_hours": 48, "min_lead_days": 1,
                   "legal_name": None, "legal_document": None}]
for t in ("orders", "customers", "order_items", "payments", "order_status_history", "staff", "settings"):
    DEFAULTS.setdefault(t, lambda: {})

_embed = embed
def embed(table, row, select):  # noqa: F811 — acrescenta o cliente ao pedido
    r = _embed(table, row, select)
    if table == "orders" and "customer:customers" in select:
        r["customer"] = next((c for c in DB["customers"] if c["id"] == row["customer_id"]), None)
    return r

def rpc(name, body):
    o = DB["orders"][0]
    hist = lambda to, note: DB["order_status_history"].append({"id": len(DB["order_status_history"]) + 1, "order_id": o["id"], "to_status": to, "note": note, "changed_at": now()})
    if name == "approve_order_date":
        assert body["p_staff_ids"] == ["s1"], body
        o["status"] = "awaiting_deposit"; hist("awaiting_deposit", "Data aprovada; aguardando sinal"); return None
    if name == "reissue_order_link":
        return "a" * 48
    if name == "register_manual_payment":
        DB["payments"].append({"id": f"p{len(DB['payments'])}", "order_id": o["id"], "kind": body["p_kind"], "amount_cents": body["p_amount_cents"],
                               "status": "confirmed", "provider": "manual", "manual_note": body["p_note"], "confirmed_at": now(), "created_at": now()})
        if body["p_kind"] == "deposit": o["status"] = "confirmed"; hist("confirmed", "Sinal confirmado")
        return "p"
    if name == "cancel_order":
        o["status"] = "cancelled"; hist("cancelled", f"Cancelado a pedido do cliente: {body['p_reason']}. Devolver R$ 30,00 por Pix em até 7 dias")
        for p in DB["payments"]: p["status"] = "refunded"
        return {"refund": True}
    raise KeyError(name)

_handler = handler
def handler(route):  # noqa: F811
    req = route.request
    path = urlparse(req.url).path
    if path == "/auth/v1/user":
        return route.fulfill(content_type="application/json", body=json.dumps(SESSION["user"]))
    m = re.match(r"^/rest/v1/rpc/(\w+)$", path)
    if m and m.group(1) != "is_staff":
        LOG.append(("rpc", m.group(1), req.post_data))
        try:
            return route.fulfill(content_type="application/json", body=json.dumps(rpc(m.group(1), json.loads(req.post_data or "{}"))))
        except KeyError:
            return route.fulfill(status=404, body="")
    if path == "/rest/v1/settings" and req.method == "PATCH":
        DB["settings"][0].update(json.loads(req.post_data)); LOG.append(("settings", req.post_data))
        return route.fulfill(status=200, headers={"content-range": "0-0/1"}, content_type="application/json", body="[]")
    return _handler(route)

errors = []
def ok(cond, msg):
    print(("ok   " if cond else "FALHA"), msg)
    if not cond: errors.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900})
    ctx.add_init_script(f"localStorage.setItem('sb-sb-auth-token', {json.dumps(json.dumps(SESSION))})")
    ctx.route("http://sb.test/**", handler)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))

    pg.goto(BASE + "/"); pg.wait_for_selector(".table")
    ok(pg.url.endswith("/pedidos"), "painel abre em Pedidos")
    ok(pg.is_visible("text=1 para aprovar") and pg.is_visible("text=Maria Cliente"), "lista mostra o pedido novo e o cliente")
    pg.click(".row-link"); pg.wait_for_selector("h2:has-text('Aprovar a data')")
    ok(pg.is_visible("text=Aceitos em"), "mostra o aceite dos termos")
    ok(pg.is_checked(".action input[type=checkbox]"), "com uma pessoa na equipe, ela já vem marcada")
    pg.click("button:has-text('Aprovar e reservar a data')")
    pg.wait_for_selector("text=Data aprovada")
    ok(DB["orders"][0]["status"] == "awaiting_deposit", "data aprovada")

    pg.click("button:has-text('Gerar link do pedido')")
    pg.wait_for_selector("input[aria-label='Link do pedido']")
    link = pg.input_value("input[aria-label='Link do pedido']")
    ok(link == "https://exemplo-de-dominio.com.br/pedido/GK-AB12CD?t=" + "a" * 48, f"link do pedido: {link}")
    wa = pg.get_attribute("a:has-text('Enviar pelo WhatsApp')", "href")
    ok("5511900000099" in wa and "sinal" in unquote(wa) and "R%24%C2%A030%2C00" in wa or "R$ 30,00" in unquote(wa).replace(" ", " "), "mensagem de WhatsApp com valor do sinal e link")

    ok(pg.is_visible("text=Confirmar sinal recebido: R$"), "mostra confirmação do sinal de 30%")
    pg.click("button:has-text('Confirmar sinal recebido')")
    pg.wait_for_selector("text=Sinal confirmado. A data está garantida.")
    pay = DB["payments"][0]
    ok(pay["kind"] == "deposit" and pay["amount_cents"] == 3000 and "Pix conferido" in pay["manual_note"], "sinal de R$ 30 registrado com a nota")
    pg.wait_for_selector("text=Confirmar saldo recebido: R$", timeout=8000)
    ok(True, "depois do sinal, mostra o saldo de 70%")
    pg.screenshot(path="pedido-detalhe.png", full_page=True)

    pg.click("button:has-text('Cancelar pedido')")
    ok(pg.is_visible("text=Devolver R$") and pg.is_visible("text=24 h antes do jogo"), "cancelamento dentro do prazo prevê devolução")
    pg.check("input[name=by] >> nth=1")
    ok(pg.is_visible("text=(cancelamento pela GK)"), "cancelamento pela GK sempre devolve")
    pg.check("input[name=by] >> nth=0")
    pg.fill("input[placeholder='Ex.: cliente desistiu do jogo']", "Cliente desistiu do jogo")
    pg.click("button:has-text('Confirmar cancelamento')")
    pg.wait_for_selector("text=Pedido cancelado.")
    ok(DB["orders"][0]["status"] == "cancelled" and pg.is_visible("text=Devolver R$ 30,00 por Pix"), "cancelado, com a devolução no histórico")
    ok(not pg.is_visible("button:has-text('Cancelar pedido')"), "pedido cancelado não pode ser cancelado de novo")

    # configurações
    pg.click(".tabs >> text=Configurações"); pg.wait_for_selector("h1:has-text('Configurações')")
    pg.fill("input[placeholder='CNPJ, e-mail, telefone ou chave aleatória']", "+5511932191997")
    pg.fill("input[placeholder='GK MIDIAS']", "GK MIDIAS")
    pg.fill("input[placeholder='SAO PAULO']", "SAO PAULO")
    pg.fill("input[type=email]", "contato@gk.teste")
    pg.click("button:has-text('Salvar configurações')")
    pg.wait_for_selector("text=Configurações salvas")
    st = DB["settings"][0]
    ok(st["pix_key"] == "+5511932191997" and st["email"] == "contato@gk.teste" and st["cancel_refund_hours"] == 24, "configurações gravadas")
    ok(st["whatsapp"] == "11932191997", "WhatsApp gravado só com números")

    mob = ctx.new_page(); mob.set_viewport_size({"width": 390, "height": 844})
    for path in ("/pedidos", "/pedidos/o1", "/configuracoes"):
        mob.goto(BASE + path); mob.wait_for_timeout(600)
        ov = mob.evaluate("document.documentElement.scrollWidth - innerWidth")
        ok(ov <= 0, f"celular {path}: sem rolagem lateral ({ov})")
    mob.screenshot(path="pedido-mobile.png", full_page=True)
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
