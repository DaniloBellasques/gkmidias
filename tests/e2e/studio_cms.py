"""Testes B e C do briefing: o GK Studio publica no site sem novo deploy.

B — Publicação de fotografia: login no Studio → Gerenciar Site → Home → envia foto de teste (vira rascunho privado)
    → prévia → publicar → o site (outra sessão, sem login) mostra → substituir → o site mostra a nova
    → despublicar → some do site e o arquivo sai do bucket público.
C — Conteúdo: cria galeria, envia várias fotos de uma vez, publica, muda a ordem; altera um texto, um preço,
    a disponibilidade (bloqueio de agenda) e uma foto da equipe; confere tudo no site.

Pré-requisitos (ver LEIA-ME.md): banco (db.sh), ponte.mjs, site na porta 5177 e Studio na 5190,
os dois construídos com VITE_SUPABASE_URL=http://localhost:54400. Nada é publicado de novo durante o teste.
"""
import json, re, subprocess, sys, tempfile, urllib.request
from datetime import date, timedelta
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from sessao import login

SITE, STUDIO, API = "http://localhost:5177", "http://localhost:5190", "http://localhost:54400"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
TMP = Path(tempfile.mkdtemp(prefix="gk-fotos-"))
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def sql(q):
    r = subprocess.run(PSQL + ["-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()

def foto(nome, cor, w=2400, h=1600):
    """Foto de teste com tamanho real de câmera (nada é ampliado pelo Studio)."""
    im = Image.new("RGB", (w, h), cor)
    d = ImageDraw.Draw(im)
    for i in range(0, w, 120): d.line([(i, 0), (i + h // 2, h)], fill=tuple(min(255, c + 40) for c in cor), width=18)
    d.rectangle([w * 0.4, h * 0.3, w * 0.6, h * 0.7], fill=(255, 255, 255))
    p = TMP / f"{nome}.jpg"
    im.save(p, quality=90)
    return str(p)

def status(url):
    try:
        return urllib.request.urlopen(url).status
    except urllib.error.HTTPError as e:
        return e.code

def site_imgs(b, path, sel, wait=2800):
    """Abre o site numa sessão nova (visitante, sem cache) e lista as imagens do trecho pedido."""
    ctx = b.new_context(viewport={"width": 1440, "height": 900})
    pg = ctx.new_page()
    pg.goto(SITE + path, wait_until="networkidle")
    pg.wait_for_timeout(wait)
    srcs = pg.eval_on_selector_all(sel, "els => els.map(e => e.getAttribute('src') || '')")
    text = pg.inner_text("body")
    ctx.close()
    return srcs, text

def upload(pg, files, n_before):
    pg.set_input_files("input[aria-label='Escolher fotos']", files)
    pg.wait_for_function(f"document.querySelectorAll('.job.is-ok').length >= {n_before + len(files)} || document.querySelector('.job.is-erro')", timeout=60000)
    errs = pg.locator(".job.is-erro").all_inner_texts()
    ok(not errs, f"envio sem erro {errs}")

def open_item(pg, title):
    pg.locator(f".lib-item:has(.lib-title:text-is('{title}')) button:has-text('Editar')").click()
    pg.wait_for_selector(".modal")

def modal_msg(pg, want):
    pg.wait_for_function(f"(document.querySelector('.modal .ok')?.innerText || document.querySelector('.modal .error')?.innerText || '').length > 0", timeout=30000)
    t = pg.inner_text(".modal .ok") if pg.locator(".modal .ok").count() else "ERRO: " + pg.inner_text(".modal .error")
    ok(want in t, f"Studio confirma: {t}")

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1440, "height": 900}); login(ctx, "kaique")
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"erro JS no Studio: {e}"))

    # ------------------------------------------------------------------ B
    print("\n== Teste B: publicação de fotografia (Home)")
    pg.goto(STUDIO + "/"); pg.click("nav#sidebar a:has-text('Visão geral')"); pg.wait_for_selector("h1:has-text('Gerenciar Site')")
    pg.click("nav#sidebar a:text-is('Home')"); pg.wait_for_selector("h2:has-text('Fotos da abertura')")
    upload(pg, [foto("teste-abertura", (20, 60, 140))], 0)
    pg.wait_for_selector(".lib-item:has(.lib-title:text-is('teste abertura'))")
    ok(pg.locator(".lib-item:has(.lib-title:text-is('teste abertura')) .badge-rascunho").count() == 1, "B4 foto entra como rascunho")
    m = json.loads(sql("select row_to_json(t) from (select id, storage_path, storage_bucket, is_public, variants, webp from media_assets where alt = 'teste abertura') t"))
    ok(m["storage_bucket"] == "privado" and not m["is_public"], f"B4 rascunho no bucket privado: {m['storage_path']}")
    ok(m["variants"] == [640, 960, 1280, 1920] and m["webp"], f"B4 versões responsivas geradas {m['variants']} e WebP")
    pub_url = f"{API}/storage/v1/object/public/media/{m['storage_path']}"
    ok(status(pub_url) >= 400 and status(f"{API}/storage/v1/object/public/privado/{m['storage_path']}") >= 400, "B4 rascunho não abre por URL pública")
    srcs, _ = site_imgs(b, "/", ".hero2 img")
    ok(not any(m["storage_path"] in s for s in srcs), "B4 rascunho não aparece no site")

    open_item(pg, "teste abertura")
    prev = pg.get_attribute(".modal .focal img", "src")
    ok("/object/sign/privado/" in prev, "B5 prévia privada por URL assinada")
    pg.locator(".modal .focal").click(position={"x": 120, "y": 60})
    pg.fill(".modal input[placeholder^='Ex.: goleiro']", "Foto de teste da abertura enviada pelo Studio")
    ok(pg.locator(".modal button:has-text('Publicar no site')").is_disabled(), "B6 publicar exige confirmar a autorização de imagem")
    pg.locator(".publish-box input[type=checkbox]").check()
    pg.click(".modal button:has-text('Publicar no site')")
    modal_msg(pg, "Publicada")
    m = json.loads(sql("select row_to_json(t) from (select id, storage_path, storage_bucket, is_public, published_at is not null as pub from media_assets where id = '%s') t" % m["id"]))
    ok(m["storage_bucket"] == "media" and m["is_public"] and m["pub"], "B7 arquivo no bucket público e cadastro publicado")
    ok(status(f"{API}/storage/v1/object/public/media/{m['storage_path']}") == 200, "B7 arquivo publicado abre pela URL pública")
    srcs, _ = site_imgs(b, "/", ".hero2 img")
    ok(any(m["storage_path"] in s for s in srcs), "B8 site (outra sessão, sem deploy) mostra a foto publicada")
    old = m["storage_path"]

    pg.set_input_files(".modal input[aria-label='Escolher a foto nova']", foto("teste-abertura-v2", (140, 40, 30)))
    modal_msg(pg, "Foto substituída")
    m = json.loads(sql("select row_to_json(t) from (select id, storage_path, storage_bucket from media_assets where id = '%s') t" % m["id"]))
    ok(m["storage_path"] != old, "B9 foto nova em caminho novo (cache não mostra a antiga)")
    ok(status(f"{API}/storage/v1/object/public/media/{old}") >= 400, "B9 arquivo antigo removido do Storage")
    srcs, _ = site_imgs(b, "/", ".hero2 img")
    ok(any(m["storage_path"] in s for s in srcs) and not any(old in s for s in srcs), "B10 site mostra a foto substituída")

    pg.click(".modal button:text-is('Despublicar')")
    modal_msg(pg, "despublicada")
    m2 = json.loads(sql("select row_to_json(t) from (select storage_bucket, is_public from media_assets where id = '%s') t" % m["id"]))
    ok(m2 == {"storage_bucket": "privado", "is_public": False}, f"B11 despublicada: volta ao bucket privado {m2}")
    ok(status(f"{API}/storage/v1/object/public/media/{m['storage_path']}") >= 400, "B11 URL pública deixa de funcionar")
    srcs, _ = site_imgs(b, "/", ".hero2 img")
    ok(not any(m["storage_path"] in s for s in srcs), "B12 foto despublicada some do site")
    pg.click(".modal button:text-is('Fechar')")

    # ------------------------------------------------------------------ C: galeria com várias fotos e ordem
    print("\n== Teste C: galeria, ordem, texto, preço, disponibilidade e equipe")
    pg.click("nav#sidebar a:text-is('Galerias')"); pg.click("a:has-text('Criar galeria')")
    pg.fill("label:has-text('Título') input", "Final Copa Teste Sub-13")
    pg.fill("input[type=datetime-local]", "2026-12-20T15:00")
    pg.fill("label:has-text('Modalidade') input", "Futsal")
    pg.click("button:text-is('Publicar')")
    pg.wait_for_selector("h2:has-text('Fotos do evento')", timeout=15000)
    slug = sql("select slug from public_events where title = 'Final Copa Teste Sub-13'")
    upload(pg, [foto("lance-1", (10, 90, 40)), foto("lance-2", (90, 10, 40)), foto("lance-3", (40, 10, 90))], 0)
    for t in ("lance 1", "lance 2", "lance 3"):
        open_item(pg, t)
        pg.locator(".publish-box input[type=checkbox]").check()
        pg.click(".modal button:has-text('Publicar no site')")
        modal_msg(pg, "Publicada")
        pg.click(".modal button:text-is('Fechar')")
    ok(sql(f"select cover_media_id is not null from public_events where slug = '{slug}'") == "t", "C primeira foto publicada vira a capa")
    srcs, _ = site_imgs(b, f"/eventos/{slug}", "main img", 1500)
    paths = json.loads(sql(f"select json_agg(m.storage_path order by em.sort) from event_media em join media_assets m on m.id = em.media_id join public_events e on e.id = em.event_id where e.slug = '{slug}'"))
    shown = [pth for pth in paths if any(pth.replace('.jpg', '') in s for s in srcs)]
    ok(len(shown) == 3, f"C galeria nova no site com as 3 fotos ({len(shown)})")
    # move a 3ª para o começo
    third = pg.locator(".lib-item").nth(2)
    third.locator("button[aria-label='Mover para antes']").click(); pg.wait_for_timeout(600)
    pg.locator(".lib-item").nth(1).locator("button[aria-label='Mover para antes']").click(); pg.wait_for_timeout(800)
    order = pg.locator(".lib-item .lib-title").all_inner_texts()
    ok(order[0] == "lance 3", f"C ordem alterada no Studio: {order}")
    srcs, _ = site_imgs(b, f"/eventos/{slug}", "#galeria img", 1500)
    first = sql("select m.storage_path from event_media em join media_assets m on m.id = em.media_id join public_events e on e.id = em.event_id where e.slug = '%s' order by em.sort limit 1" % slug)
    idx = [i for i, s in enumerate(srcs) if first.replace(".jpg", "") in s]
    others = [i for i, s in enumerate(srcs) if any(pth.replace(".jpg", "") in s for pth in paths if pth != first)]
    ok(idx and others and min(idx) < min(others), "C nova ordem aparece no site")

    # texto
    pg.click("nav#sidebar a:text-is('Textos institucionais')")
    pg.fill("fieldset:has(legend:text-is('Abertura')) label:has-text('Título') input", "Título publicado pelo GK Studio.")
    pg.click("button:has-text('Salvar textos')"); pg.wait_for_selector(".ok:has-text('Textos salvos')")
    _, text = site_imgs(b, "/", "img", 800)
    ok("Título publicado pelo GK Studio." in text, "C texto alterado aparece no site")
    pg.fill("fieldset:has(legend:text-is('Abertura')) label:has-text('Título') input", "")
    pg.click("button:has-text('Salvar textos')"); pg.wait_for_selector(".ok:has-text('Textos salvos')")

    # preço
    pg.click("nav#sidebar a:text-is('Serviços e preços')")
    card = pg.locator(".svc-item:has(input[value='Flyer esportivo'])")
    card.locator("label:has-text('Preço') input").fill("35,00")
    card.locator("button:text-is('Salvar')").click()
    card.locator(".ok").wait_for()
    ok("R$ 35,00" in card.locator(".ok").inner_text(), "C preço salvo pelo responsável")
    _, text = site_imgs(b, "/", "img", 800)
    ok("R$ 35,00" in text.replace("\xa0", " "), "C novo preço aparece no site")
    q = json.loads(urllib.request.urlopen(urllib.request.Request(f"{API}/rest/v1/rpc/quote_preview", data=json.dumps({"cart": [{"itemId": sql("select id from catalog_items where slug='flyer-esportivo'"), "quantity": 1}]}).encode(), headers={"content-type": "application/json", "apikey": "teste"})).read())
    ok(q["total"] == 3500, f"C novo orçamento usa o preço novo: {q['total']}")
    card.locator("label:has-text('Preço') input").fill("30,00"); card.locator("button:text-is('Salvar')").click(); pg.wait_for_timeout(600)

    # disponibilidade
    day = date.today() + timedelta(days=10)
    pg.click("nav#sidebar a:text-is('Agenda')")
    pg.fill("form:has(legend:has-text('Bloquear agenda')) input[type=date]", day.isoformat())
    pg.fill("form:has(legend:has-text('Bloquear agenda')) label:has-text('Motivo') input", "Folga (teste)")
    pg.click("button:text-is('Bloquear')"); pg.wait_for_selector(".ok:has-text('Dia bloqueado')")
    ok(pg.locator(".agenda-item.is-block:has-text('Folga (teste)')").count() == 1, "C bloqueio aparece na agenda do Studio")
    av = json.loads(urllib.request.urlopen(urllib.request.Request(f"{API}/rest/v1/rpc/get_availability", data=json.dumps({"from_date": day.isoformat(), "to_date": day.isoformat()}).encode(), headers={"content-type": "application/json", "apikey": "teste"})).read())
    ok(av[0]["status"] == "full", f"C dia bloqueado fica indisponível para o site: {av}")
    sctx = b.new_context(viewport={"width": 1280, "height": 900}); sp = sctx.new_page(); sp.goto(SITE + "/agendar", wait_until="networkidle"); sp.wait_for_timeout(800)
    months = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
    if day.month != date.today().month: sp.click("button[aria-label='Próximo mês']")
    lab = sp.get_attribute(f"button.cal-day[aria-label^='{day.day} de {months[day.month - 1]}']", "aria-label")
    ok(lab and lab.endswith("indisponível"), f"C calendário do site: {lab}")
    sctx.close()

    # foto da equipe
    pg.click("nav#sidebar a:text-is('Equipe')"); pg.wait_for_selector(".team-admin-item")
    ana = pg.locator(".team-admin-item:has(input[value='Ana Clara'])")
    slot = ana.locator(".slot:has(.slot-label:text-is('Foto 2'))")
    slot.locator("input[type=checkbox]").check()
    slot.locator("input[type=file]").set_input_files(foto("ana-nova", (60, 60, 60), 1600, 2400))
    slot.locator(".ok").wait_for(timeout=30000)
    path_ana = sql("select m.storage_path from team_members t join media_assets m on m.id = t.photo2_media_id where t.name = 'Ana Clara'")
    srcs, _ = site_imgs(b, "/", "#sobre img", 1500)
    ok(path_ana.startswith("equipe/") and any(path_ana in s for s in srcs), "C nova foto da Ana Clara aparece na seção Quem faz a GK")

    ctx.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
