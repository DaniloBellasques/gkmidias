"""Teste do site (Pix do pedido, páginas legais, aviso de cookies) contra um Supabase simulado.
Build: VITE_SUPABASE_URL=http://sb.test VITE_SUPABASE_ANON_KEY=teste; preview na porta 5177."""
import json, re, sys, time
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

BASE = "http://localhost:5177"
SETTINGS = {"businessName": "GK Mídias", "whatsapp": "11932191997", "instagram": "gk.midias", "email": None, "banlekUrl": None,
            "minLeadDays": 1, "cancelRefundHours": 24, "legalName": None, "legalDocument": None, "termsVersion": "2026-12-02", "depositPercent": 30}
ORDER = {"code": "GK-AB12CD", "status": "awaiting_deposit", "format": "package", "eventDate": "2026-12-20", "startTime": "15:00", "sport": "Futsal",
         "category": "Sub-11", "team": "Time A", "opponent": "Time B", "championship": "Copa", "venueName": "Ginásio", "athletes": 1,
         "itemsSubtotal": 10000, "discount": 0, "travel": 0, "travelStatus": "ok", "total": 10000, "deposit": 3000, "balance": 7000,
         "banlekAlbumUrl": None, "items": [{"name": "Vídeo do jogo", "detail": "valor fixo", "amount": 6000, "isAddon": False},
         {"name": "Gravação com câmera profissional", "detail": "valor fixo", "amount": 4000, "isAddon": True}], "payments": [], "received": 0, "stage": None, "links": []}
PAY = {"refundHours": 24, "refundUntil": "2026-12-19T18:00:00+00:00", "cancellable": True,
       "due": {"kind": "deposit", "amount": 3000, "deadline": "2026-12-05T12:00:00+00:00", "pix": {"key": "+5511932191997", "name": "GK MIDIAS", "city": "SAO PAULO", "txid": "GKAB12CD"}}}
CATALOG = [
    {"id": "1", "kind": "package", "name": "Vídeo do jogo", "slug": "video-do-jogo", "description": "x", "model": "fixed", "unit_cents": 6000, "iphone_option": True, "sort": 1, "coverage_format": "package"},
    {"id": "2", "kind": "service", "name": "Fotografia esportiva", "slug": "fotografia-esportiva", "description": "y", "model": "fixed", "unit_cents": 0, "iphone_option": True, "sort": 2, "coverage_format": None},
]

def handler(route):
    req = route.request; path = urlparse(req.url).path
    j = lambda d: route.fulfill(content_type="application/json", body=json.dumps(d))
    if req.method == "OPTIONS": return route.fulfill(status=200, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
    if path.endswith("/rpc/get_public_settings"): return j(SETTINGS)
    if path.endswith("/rpc/get_order_for_customer"): return j(ORDER)
    if path.endswith("/rpc/get_order_payment_info"): return j(PAY)
    if path.endswith("/catalog_items"): return j(CATALOG)
    if path.startswith("/rest/v1/"): return j([])
    return route.fulfill(status=404, body="")

def crc16(s):
    c = 0xFFFF
    for ch in s.encode():
        c ^= ch << 8
        for _ in range(8): c = ((c << 1) ^ 0x1021) & 0xFFFF if c & 0x8000 else (c << 1) & 0xFFFF
    return f"{c:04X}"

errors = []
def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
    ctx.route("http://sb.test/**", handler)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS: {e}"))

    pg.goto(BASE + "/"); pg.wait_for_selector(".cookie-notice")
    ok(pg.is_visible("text=não usa cookies de rastreamento"), "aviso de cookies na primeira visita")
    pg.wait_for_selector("text=Sob orçamento")
    ok(pg.is_visible("text=A partir de R$"), "serviço com preço: 'A partir de'")
    ok(pg.locator(".foot >> text=Política de privacidade").count() >= 1 and pg.locator(".foot >> text=Termos de serviço").count() == 1, "links legais no rodapé")
    pg.click(".cookie-notice button"); pg.reload(); pg.wait_for_timeout(800)
    ok(pg.locator(".cookie-notice").count() == 0, "aviso não volta depois de 'Entendi'")

    for path, h1 in (("/privacidade", "Política de privacidade"), ("/termos", "Termos de serviço"), ("/pagamentos", "Pagamentos e cancelamento"), ("/cookies", "Política de cookies")):
        pg.goto(BASE + path); pg.wait_for_selector(f"h1:has-text('{h1}')")
        ok(pg.title().startswith(h1), f"{path}: título {pg.title()!r}")
    pg.goto(BASE + "/pagamentos"); pg.wait_for_timeout(500)
    t = pg.inner_text(".legal")
    ok("Até 24 horas antes" in t and "saldo de 70% é pago no dia do jogo" in t and "sempre devolvido" not in t or "devolvido integralmente" in t, "regras de pagamento e cancelamento")
    pg.goto(BASE + "/privacidade"); pg.wait_for_timeout(500)
    t = pg.inner_text(".legal")
    ok("(11) 93219-1997" in t and "art. 18" in t and "ANPD" in t, "privacidade com contato, direitos e ANPD")

    pg.goto(BASE + "/pedido/GK-AB12CD?t=abc"); pg.wait_for_selector("#pix-title")
    ok(pg.inner_text("#pix-title").replace(" ", " ") == "Pague o sinal por Pix: R$ 30,00", "valor do sinal")
    code = pg.input_value("input[aria-label='Pix copia e cola']")
    ok(code.startswith("000201") and "br.gov.bcb.pix" in code and "+5511932191997" in code and "540530.00" in code and "GKAB12CD" in code, "código Pix com chave, valor e pedido")
    ok(code[-4:] == crc16(code[:-4]), "CRC do código Pix confere")
    pg.click("button:has-text('Copiar código Pix')")
    ok(pg.evaluate("navigator.clipboard.readText()") == code, "código copiado")
    wa = pg.get_attribute("a:has-text('Enviar comprovante no WhatsApp')", "href")
    ok(wa.startswith("https://wa.me/5511932191997"), "comprovante vai para o WhatsApp da GK")
    ok(pg.is_visible("text=Pedir cancelamento") and pg.is_visible("text=o sinal é devolvido"), "política de cancelamento e botão no pedido")
    pg.screenshot(path="pedido-pix.png", full_page=True)

    mob = ctx.new_page(); mob.set_viewport_size({"width": 375, "height": 800})
    for path in ("/pedido/GK-AB12CD?t=abc", "/privacidade", "/pagamentos", "/"):
        mob.goto(BASE + path); mob.wait_for_timeout(900)
        ov = mob.evaluate("document.documentElement.scrollWidth - innerWidth")
        ok(ov <= 0, f"celular {path}: sem rolagem lateral ({ov})")
    mob.goto(BASE + "/pedido/GK-AB12CD?t=abc"); mob.wait_for_timeout(900); mob.screenshot(path="pedido-pix-mobile.png", full_page=True)
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
