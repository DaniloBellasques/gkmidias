"""Teste F do briefing (identidade visual) e revisão responsiva dos dois aplicativos.

F: nova logo no site (cabeçalho, menu do celular, rodapé) e no GK Studio (entrada, barra, menu),
   sem distorção, favicon, ícones do app, manifesto, imagem de compartilhamento e troca da logo pelo Studio.
Responsivo: páginas do site e do Studio em 360, 390, 430, 768, 1024, 1440 e 1920 px, sem rolagem lateral,
sem erro de JavaScript e sem foto distorcida."""
import json, sys, urllib.request
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
from sessao import login

SITE, STUDIO = "http://localhost:5177", "http://localhost:5190"
DIST = Path("/home/claude/gk/apps/site/dist")
WIDTHS = [360, 390, 430, 768, 1024, 1440, 1920]
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def logo_check(pg, sel, label):
    el = pg.locator(sel).first
    el.wait_for(state="visible", timeout=8000)
    pg.wait_for_function(f"(() => {{ const i = document.querySelector({json.dumps(sel)}); return i && i.complete && i.naturalWidth > 0; }})()", timeout=8000)
    d = el.evaluate("i => ({nw: i.naturalWidth, nh: i.naturalHeight, w: i.getBoundingClientRect().width, h: i.getBoundingClientRect().height, src: i.currentSrc})")
    ratio_ok = abs((d["w"] / d["h"]) - (d["nw"] / d["nh"])) < 0.03 * (d["nw"] / d["nh"])
    ok(d["nw"] > 0 and ratio_ok and d["h"] >= 30, f"{label}: logo nítida e sem distorção ({d['w']:.0f}×{d['h']:.0f} px na tela, arquivo {d['nw']}×{d['nh']})")
    return d

def fetch(url):
    with urllib.request.urlopen(url) as r:
        return r.status, r.headers.get("content-type", ""), r.read()

with sync_playwright() as p:
    b = p.chromium.launch()
    print("== F: site")
    for w in (1440, 390):
        pg = b.new_page(viewport={"width": w, "height": 900})
        pg.goto(SITE + "/", wait_until="networkidle")
        d = logo_check(pg, "header .brand-img", f"[{w}] cabeçalho")
        ok("/marca/logo-gk-midias" in d["src"], f"[{w}] cabeçalho usa a logo nova")
        bg = pg.eval_on_selector("header .brand-plate", "e => getComputedStyle(e).backgroundColor")
        ok(bg == "rgb(255, 255, 255)", f"[{w}] logo sobre placa clara (letras azul-marinho legíveis)")
        if w < 900:
            pg.click("header button[aria-expanded]")
            pg.wait_for_timeout(300)
            ok(pg.locator("header .brand-img").first.is_visible(), f"[{w}] logo visível com o menu do celular aberto")
            pg.keyboard.press("Escape")
        pg.locator("footer").scroll_into_view_if_needed(); pg.wait_for_timeout(300)
        logo_check(pg, "footer .brand-img", f"[{w}] rodapé")
        ok("Desenvolvido por OKAMI" in pg.inner_text("footer"), f"[{w}] crédito da OKAMI no rodapé")
        pg.close()
    for path, size in (("/favicon.ico", None), ("/favicon-32.png", (32, 32)), ("/apple-touch-icon.png", (180, 180)), ("/icon-192.png", (192, 192)), ("/icon-512.png", (512, 512)), ("/icon-512-maskable.png", (512, 512))):
        st, ct, body = fetch(SITE + path)
        okimg = True
        if size:
            import io
            okimg = Image.open(io.BytesIO(body)).size == size
        ok(st == 200 and okimg, f"ícone {path} ({ct})")
    st, _, body = fetch(SITE + "/manifest.webmanifest")
    man = json.loads(body)
    ok(st == 200 and man["name"] == "GK Mídias" and len(man["icons"]) == 3, "manifesto do app com nome e ícones")
    html = (DIST / "index.html").read_text()
    ok('og-padrao.jpg' in html and Image.open(DIST / "og-padrao.jpg").size == (1200, 630), "imagem de compartilhamento nova (1200×630) no build de produção")
    ok('/marca/logo-gk-midias.png' in html, "logo nova nos dados estruturados (Google)")

    print("\n== F: GK Studio")
    for w in (1440, 390):
        c = b.new_context(viewport={"width": w, "height": 900}); pg = c.new_page()
        pg.goto(STUDIO + "/")
        logo_check(pg, ".shell .studio-logo img", f"[{w}] tela de entrada do Studio")
        c.close()
        c = b.new_context(viewport={"width": w, "height": 900}); login(c, "kaique"); pg = c.new_page()
        pg.goto(STUDIO + "/pedidos"); pg.wait_for_selector("h1:has-text('Pedidos')")
        logo_check(pg, ".topbar .studio-logo img", f"[{w}] barra do Studio")
        if w < 900:
            pg.click(".menu-btn"); pg.wait_for_timeout(300)
            box = pg.locator("#sidebar").bounding_box()
            ok(box["x"] >= 0 and pg.locator("#sidebar a:text-is('Portfólio')").is_visible(), f"[{w}] menu lateral abre no celular")
            pg.click("#sidebar a:text-is('Portfólio')"); pg.wait_for_selector("h1:has-text('Portfólio')")
            ok(pg.locator("#sidebar").bounding_box()["x"] < 0, f"[{w}] menu fecha ao escolher a página")
        c.close()
    for path in ("/favicon-32.png", "/apple-touch-icon.png", "/manifest.webmanifest"):
        ok(fetch(STUDIO + path)[0] == 200, f"Studio: {path}")

    print("\n== F: trocar a logo pelo Studio (sem novo deploy)")
    c = b.new_context(viewport={"width": 1280, "height": 900}); login(c, "kaique"); pg = c.new_page()
    pg.goto(STUDIO + "/site/identidade"); pg.wait_for_selector("h2:has-text('Logo')")
    pg.set_input_files("input[aria-label='Arquivo da logo']", "/home/claude/gk/apps/site/public/marca/logo-gk-midias-empilhado.png")
    pg.wait_for_selector(".ok:has-text('Logo trocada')", timeout=20000)
    s = b.new_page(); s.goto(SITE + "/", wait_until="networkidle"); s.wait_for_timeout(600)
    src = s.get_attribute("header .brand-img", "src") or ""
    ok("/storage/v1/object/public/media/logos/" in src, "site mostra a logo enviada pelo Studio")
    logo_check(s, "header .brand-img", "logo enviada")
    s.close()
    pg.click("button:has-text('Voltar para a logo oficial')"); pg.click("button:has-text('Confirmar')")
    pg.wait_for_selector(".ok:has-text('Logo oficial de volta')")
    s = b.new_page(); s.goto(SITE + "/", wait_until="networkidle"); s.wait_for_timeout(600)
    ok("/marca/logo-gk-midias" in (s.eval_on_selector("header .brand-img", "i => i.currentSrc") or ""), "voltar para a logo oficial funciona")
    s.close(); c.close()

    print("\n== responsividade")
    site_pages = ["/", "/agendar", "/eventos", "/autorizacao", "/privacidade", "/termos", "/pagamentos", "/cookies"]
    studio_pages = ["/pedidos", "/agenda", "/clientes", "/financeiro", "/eventos", "/site/visao-geral", "/site/home", "/site/portfolio",
                    "/site/galerias", "/site/equipe", "/site/servicos", "/site/identidade", "/site/textos", "/site/contato", "/site/redes", "/site/comercial"]
    total = bad = 0
    for app, base, pages, who in (("site", SITE, site_pages, None), ("Studio", STUDIO, studio_pages, "kaique")):
        for w in WIDTHS:
            c = b.new_context(viewport={"width": w, "height": 900})
            if who: login(c, who)
            pg = c.new_page(); errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            for path in pages:
                errs.clear()
                pg.goto(base + path, wait_until="networkidle"); pg.wait_for_timeout(250)
                sw = pg.evaluate("document.documentElement.scrollWidth")
                dist = pg.evaluate("""[...document.images].filter(i => i.complete && i.naturalWidth && i.getBoundingClientRect().width > 4).filter(i => {
                    const r = i.getBoundingClientRect(), f = getComputedStyle(i).objectFit;
                    return f !== 'cover' && f !== 'contain' && Math.abs(r.width / r.height - i.naturalWidth / i.naturalHeight) > 0.03 * (i.naturalWidth / i.naturalHeight); }).map(i => i.currentSrc.slice(-40))""")
                total += 1
                if sw > w or errs or dist:
                    bad += 1
                    print(f"FALHA {app} {path} {w}px: largura {sw}, erros {errs[:1]}, distorcidas {dist[:2]}")
            if app == "Studio" and w <= 430:
                pg.goto(base + "/site/portfolio", wait_until="networkidle")
                pg.locator(".lib-item button:has-text('Editar')").first.click()
                m = pg.locator(".modal").bounding_box()
                if m["x"] < 0 or m["x"] + m["width"] > w: bad += 1; print(f"FALHA editor de foto passa da tela em {w}px")
                total += 1
            c.close()
    ok(bad == 0, f"responsividade: {total - bad} de {total} combinações sem problema")
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
