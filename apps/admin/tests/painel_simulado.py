"""Teste ponta a ponta do GK Admin contra um Supabase simulado (intercepta sb.test no navegador).

Uso (Python com playwright e Pillow):
  VITE_SUPABASE_URL=http://sb.test VITE_SUPABASE_ANON_KEY=teste VITE_SITE_URL=https://exemplo-de-dominio.com.br \
    pnpm --filter @gk/admin exec vite build --outDir /tmp/admin-teste
  pnpm --filter @gk/admin exec vite preview --outDir /tmp/admin-teste --port 5190
  python3 apps/admin/tests/painel_simulado.py
Não substitui o teste com um Supabase de verdade: as regras do banco são testadas em supabase/tests.
"""
import json, re, time, uuid, io, sys
from urllib.parse import urlparse, parse_qs, unquote
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
import os, tempfile
os.chdir(tempfile.mkdtemp())
_im = Image.new("RGB", (4000, 3000), (16, 43, 80)); ImageDraw.Draw(_im).ellipse([1000, 500, 3000, 2500], fill=(198, 160, 74))
_im.save("big1.jpg", quality=95); _im.rotate(90, expand=True).save("big2.jpg", quality=95)
ORIG = os.path.getsize("big1.jpg")

BASE = "http://localhost:5190"
DB = {"public_events": [], "teams": [], "championships": [], "event_media": [], "media_assets": [], "orders": [],
      "staff": [{"id": "s1", "name": "Kaique", "active": True, "role": "owner", "user_id": "aaaaaaaa-0000-4000-8000-000000000002"}]}
FILES = {}
LOG = []

def now(): return time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())

def filters(qs):
    out = []
    for k, vs in qs.items():
        if k in ("select", "order", "limit", "offset", "on_conflict", "columns"): continue
        for v in vs:
            m = re.match(r"^eq\.(.*)$", v)
            if m: out.append((k, m.group(1)))
    return out

def _s(x): return str(x).lower() if isinstance(x, bool) else str(x)
def match(row, fl): return all(_s(row.get(k)) == v for k, v in fl)

def embed(table, row, select):
    r = dict(row)
    if table == "public_events" and "gallery:event_media(count)" in select:
        r["gallery"] = [{"count": sum(1 for x in DB["event_media"] if x["event_id"] == row["id"])}]
    if table == "event_media" and "media:media_assets" in select:
        r["media"] = next((m for m in DB["media_assets"] if m["id"] == row["media_id"]), None)
    return r

DEFAULTS = {
    "public_events": lambda: {"id": str(uuid.uuid4()), "status": "draft", "published_at": None, "cover_media_id": None, "created_at": now(), "updated_at": now()},
    "teams": lambda: {"id": str(uuid.uuid4()), "is_public": False, "short_name": None, "city": None, "sport": None, "instagram": None, "description": None},
    "championships": lambda: {"id": str(uuid.uuid4()), "is_public": False, "season": None, "sport": None, "organizer": None, "description": None},
    "media_assets": lambda: {"id": str(uuid.uuid4()), "is_public": False, "alt": ""},
    "event_media": lambda: {"sort": 0},
}

def check(table, row):
    if "slug" in row and not re.match(r"^[a-z0-9]+(-[a-z0-9]+)*$", row["slug"]):
        return "new row violates check constraint \"teams_slug_check\""
    if "slug" in row and any(r["slug"] == row["slug"] and r.get("id") != row.get("id") for r in DB[table]):
        return f"duplicate key value violates unique constraint \"{table}_slug_key\""
    return None

def rest(route, req, table, qs):
    method = req.method
    single = "vnd.pgrst.object" in (req.headers.get("accept") or "")
    select = unquote(qs.get("select", ["*"])[0])
    fl = filters(qs)
    def reply(rows, status=200):
        if single:
            if len(rows) != 1:
                return route.fulfill(status=406, content_type="application/json", body=json.dumps({"code": "PGRST116", "message": "JSON object requested, multiple (or no) rows returned", "details": "", "hint": None}))
            return route.fulfill(status=status, content_type="application/json", body=json.dumps(rows[0]))
        return route.fulfill(status=status, content_type="application/json", body=json.dumps(rows))
    if method == "GET":
        rows = [embed(table, r, select) for r in DB[table] if match(r, fl)]
        order = qs.get("order", [""])[0]
        if order:
            col, *rest_ = order.split(".")
            rows.sort(key=lambda r: (r.get(col) is None, r.get(col)), reverse="desc" in rest_)
        return reply(rows)
    if method == "POST":
        body = json.loads(req.post_data or "{}")
        items = body if isinstance(body, list) else [body]
        out = []
        for it in items:
            row = {**DEFAULTS[table](), **it}
            err = check(table, row)
            if err: return route.fulfill(status=409, content_type="application/json", body=json.dumps({"code": "23505", "message": err}))
            if table == "public_events" and row["status"] == "published": row["published_at"] = now()
            DB[table].append(row); out.append(row)
        LOG.append(("insert", table, out))
        return reply(out, 201)
    if method == "PATCH":
        body = json.loads(req.post_data or "{}")
        out = []
        for r in DB[table]:
            if match(r, fl):
                cand = {**r, **body}
                err = check(table, cand)
                if err: return route.fulfill(status=409, content_type="application/json", body=json.dumps({"code": "23505", "message": err}))
                if table == "public_events" and body.get("status") == "published" and r["status"] != "published": cand["published_at"] = now()
                r.update(cand); r["updated_at"] = now(); out.append(r)
        LOG.append(("update", table, body))
        return reply(out)
    if method == "DELETE":
        gone = [r for r in DB[table] if match(r, fl)]
        DB[table] = [r for r in DB[table] if not match(r, fl)]
        if table == "media_assets":  # cascatas do banco real
            ids = {g["id"] for g in gone}
            DB["event_media"] = [x for x in DB["event_media"] if x["media_id"] not in ids]
            for e in DB["public_events"]:
                if e.get("cover_media_id") in ids: e["cover_media_id"] = None
        if table == "public_events":
            ids = {g["id"] for g in gone}
            DB["event_media"] = [x for x in DB["event_media"] if x["event_id"] not in ids]
        LOG.append(("delete", table, len(gone)))
        return reply(gone)

def handler(route):
    req = route.request
    u = urlparse(req.url); qs = parse_qs(u.query); path = u.path
    if req.method == "OPTIONS":
        return route.fulfill(status=200, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"})
    if path == "/rest/v1/rpc/is_staff": return route.fulfill(content_type="application/json", body="true")
    if path == "/auth/v1/user": return route.fulfill(content_type="application/json", body=json.dumps(SESSION["user"]))
    m = re.match(r"^/rest/v1/(\w+)$", path)
    if m: return rest(route, req, m.group(1), qs)
    m = re.match(r"^/storage/v1/object/public/media/(.+)$", path)
    if m:
        data = FILES.get(m.group(1))
        return route.fulfill(status=200 if data else 404, content_type="image/jpeg", body=data or b"")
    m = re.match(r"^/storage/v1/object/media/(.+)$", path)
    if m and req.method == "POST":
        raw = req.post_data_buffer
        ct = req.headers.get("content-type", "")
        if "multipart/form-data" in ct:
            bnd = ("--" + ct.split("boundary=")[1]).encode()
            for part in raw.split(bnd):
                head, _, body = part.partition(b"\r\n\r\n")
                if b"image/" in head or b"filename" in head:
                    raw = body.rsplit(b"\r\n", 1)[0]
        FILES[m.group(1)] = raw
        LOG.append(("upload", m.group(1), len(raw)))
        return route.fulfill(content_type="application/json", body=json.dumps({"Key": f"media/{m.group(1)}", "Id": str(uuid.uuid4())}))
    if path == "/storage/v1/object/media" and req.method == "DELETE":
        for p in json.loads(req.post_data or "{}").get("prefixes", []): FILES.pop(p, None); LOG.append(("rm", p))
        return route.fulfill(content_type="application/json", body="[]")
    if path == "/functions/v1/site-rebuild":
        return route.fulfill(content_type="application/json", body=json.dumps({"status": "not_configured", "message": "Deploy Hook da Vercel ainda não configurado."}))
    print("NÃO SIMULADO:", req.method, req.url); return route.fulfill(status=501, body="")

SESSION = {"access_token": "x", "refresh_token": "y", "token_type": "bearer", "expires_in": 3600, "expires_at": int(time.time()) + 3600,
           "user": {"id": "aaaaaaaa-0000-4000-8000-000000000002", "email": "kaique@gk.teste", "aud": "authenticated", "role": "authenticated", "app_metadata": {}, "user_metadata": {}, "created_at": now()}}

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
    pg.on("console", lambda m: m.type == "error" and print("console:", m.text))

    pg.goto(BASE + "/"); pg.wait_for_url("**/pedidos")
    ok(True, "login reconhecido e / vai para /pedidos")
    pg.click(".tabs >> text=Eventos"); pg.wait_for_selector("text=Nenhum evento cadastrado")
    pg.screenshot(path="adm-1-vazio.png")

    # validação: sem título
    pg.click("text=Novo evento"); pg.wait_for_selector("h1:has-text('Novo evento')")
    ok(pg.is_visible("text=Salve o evento para enviar as fotos"), "galeria só depois de salvar")
    pg.click("button:has-text('Salvar rascunho')")
    ok(pg.is_visible("text=Informe o título"), "valida título obrigatório")

    pg.fill("input[placeholder='Final da Copa ABC Sub-13']", "Final da Copa ABC Sub-13")
    pg.fill("input[type=datetime-local]", "2026-11-20T10:00")
    slug = pg.input_value(".prefix-input input")
    ok(slug == "final-da-copa-abc-sub-13-2026-11-20", f"endereço sugerido: {slug}")
    pg.fill("input[placeholder='Futsal']", "Futsal")
    pg.fill("input[placeholder='https://…']", "http://banlek.com/x")
    pg.click("button:has-text('Salvar rascunho')")
    ok(pg.is_visible("text=precisa começar com https://"), "valida link da Banlek")
    pg.fill("input[placeholder='https://…']", "https://banlek.com/album-teste")

    # cadastro rápido de equipes e campeonato
    for label, name in (("Mandante", "Time A"), ("Visitante", "Time B"), ("Campeonato", "Copa ABC")):
        box = pg.locator(".pick", has_text=label)
        box.locator("button:has-text('Cadastrar')").click()
        box.locator("input[placeholder=Nome]").fill(name)
        box.locator("button:has-text('Criar')").click()
        pg.wait_for_function(f"[...document.querySelectorAll('.pick select')].some(s => s.selectedOptions[0]?.text === {json.dumps(name)})")
    ok([t["slug"] for t in DB["teams"]] == ["time-a", "time-b"] and DB["championships"][0]["slug"] == "copa-abc", "equipes e campeonato criados na hora, com endereço")

    pg.click("button:has-text('Salvar rascunho')")
    pg.wait_for_selector("text=Rascunho salvo")
    ev = DB["public_events"][0]
    ok(pg.url.endswith(f"/eventos/{ev['id']}"), "após salvar, abre a edição do evento")
    ok(ev["status"] == "draft" and ev["home_team_id"] == DB["teams"][0]["id"] and ev["away_team_id"] == DB["teams"][1]["id"], "rascunho com mandante e visitante")
    ok(ev["starts_at"].startswith("2026-11-20T13:00"), f"horário convertido para UTC: {ev['starts_at']}")

    # envio sem confirmação de autorização → oculta
    pg.set_input_files("input[type=file]", ["big1.jpg"])
    pg.wait_for_selector(".job.is-ok"); pg.wait_for_selector(".thumb")
    m1 = DB["media_assets"][0]
    ok(m1["is_public"] is False, "sem confirmação de autorização a foto fica oculta")
    ok(ev["cover_media_id"] is None, "foto oculta não vira capa")
    img = Image.open(io.BytesIO(FILES[m1["storage_path"]]))
    ok(img.size == (2400, 1800) and (m1["width"], m1["height"]) == (2400, 1800), f"reduzida para 2400 px: {img.size}")
    ok(len(FILES[m1["storage_path"]]) < ORIG, f"arquivo menor que o original: {len(FILES[m1['storage_path']])} bytes")
    ok(m1["storage_path"].startswith(f"eventos/{ev['id']}/"), "guardada na pasta do evento")

    # com confirmação → pública e vira capa
    pg.check(".drop input[type=checkbox]")
    pg.set_input_files("input[type=file]", ["big2.jpg"])
    pg.wait_for_function("document.querySelectorAll('.thumb').length === 2")
    m2 = DB["media_assets"][1]
    ok(m2["is_public"] is True and ev["cover_media_id"] == m2["id"], "com confirmação: pública e vira capa")
    img2 = Image.open(io.BytesIO(FILES[m2["storage_path"]]))
    ok(img2.size == (1800, 2400), f"vertical preservada: {img2.size}")
    ok(pg.locator(".thumb .tag-gold").count() == 1, "selo Capa na galeria")
    pg.screenshot(path="adm-2-galeria.png", full_page=True)

    # mostrar a oculta, usar como capa, reordenar
    first = pg.locator(".thumb").nth(0)
    first.locator("button:has-text('Mostrar')").click()
    pg.wait_for_function("!document.querySelector('.thumb').classList.contains('is-hidden')")
    ok(DB["media_assets"][0]["is_public"] is True, "foto liberada manualmente")
    pg.locator(".thumb").nth(0).locator("button:has-text('Usar como capa')").click()
    pg.wait_for_function("document.querySelector('.thumb .tag-gold') && document.querySelectorAll('.thumb')[0].querySelector('.tag-gold')")
    ok(ev["cover_media_id"] == m1["id"], "capa trocada")
    pg.locator(".thumb").nth(0).locator("button[aria-label='Mover para frente']").click()
    pg.wait_for_function(f"document.querySelectorAll('.thumb img')[1].src.includes({json.dumps(m1['storage_path'])})")
    order = [x["media_id"] for x in sorted(DB["event_media"], key=lambda x: x["sort"])]
    ok(order == [m2["id"], m1["id"]], "ordem trocada")

    # ocultar a capa tira a capa
    pg.locator(".thumb").nth(1).locator("button:has-text('Ocultar')").click()
    pg.wait_for_function("document.querySelectorAll('.thumb.is-hidden').length === 1")
    ok(ev["cover_media_id"] is None, "ocultar a foto de capa remove a capa")

    # publicar
    pg.click("button:has-text('Publicar')")
    pg.wait_for_selector("text=Publicado. A página já está no ar.")
    ok(ev["status"] == "published", "evento publicado")
    ok(pg.is_visible("a[href='https://exemplo-de-dominio.com.br/eventos/final-da-copa-abc-sub-13-2026-11-20']"), "link da página pública exibido")

    # remover foto (dois passos) apaga arquivo e registro
    path_rm = m1["storage_path"]
    btn = pg.locator(".thumb").nth(1).locator(".btn-danger")
    btn.click(); ok(btn.inner_text() == "Confirmar", "remoção pede confirmação")
    btn.click(); pg.wait_for_function("document.querySelectorAll('.thumb').length === 1")
    ok(path_rm not in FILES and all(m["id"] != m1["id"] for m in DB["media_assets"]), "foto removida do Storage e do banco")

    # prévias
    pg.click("button:has-text('Atualizar prévias do site')")
    pg.wait_for_selector("text=Deploy Hook da Vercel ainda não configurado")
    ok(True, "botão de prévias informa que o hook não está configurado")

    # lista
    pg.click(".tabs >> text=Eventos"); pg.wait_for_selector(".table")
    row = pg.locator(".table tbody tr").first.inner_text()
    ok("Final da Copa ABC Sub-13" in row and "Publicado" in row and "Sim" in row, f"lista: {row!r}")
    pg.fill("input[type=search]", "inexistente"); ok(pg.is_visible("text=Nenhum evento com esses filtros"), "busca filtra")
    pg.screenshot(path="adm-3-lista.png")

    # equipes: editar, endereço duplicado, ocultar
    pg.click(".tabs >> text=Equipes"); pg.wait_for_selector(".reg-item")
    pg.click(".reg-item:has-text('Time B')")
    pg.fill(".reg-form .prefix-input input", "time-a")
    pg.click(".reg-form button:has-text('Salvar')")
    pg.wait_for_selector("text=Já existe um cadastro com esse endereço", timeout=5000)
    ok(True, "endereço duplicado com mensagem clara")
    pg.fill(".reg-form .prefix-input input", "time-b")
    pg.fill(".reg-form input[placeholder='EC Água Santa']", "Time B Futsal")
    pg.uncheck(".reg-form input[type=checkbox]")
    pg.click(".reg-form button:has-text('Salvar')")
    pg.wait_for_selector(".reg-item:has-text('Time B Futsal') .tag")
    ok(DB["teams"][1]["name"] == "Time B Futsal" and DB["teams"][1]["is_public"] is False, "equipe editada e ocultada")
    pg.click("button:has-text('Nova equipe')")
    pg.fill(".reg-form input[placeholder='EC Água Santa']", "São Caetano")
    ok(pg.input_value(".reg-form .prefix-input input") == "sao-caetano", "endereço sugerido sem acento")
    pg.screenshot(path="adm-4-equipes.png")
    pg.click(".tabs >> text=Campeonatos"); pg.wait_for_selector(".reg-item:has-text('Copa ABC')")
    ok(pg.is_visible("button:has-text('Novo campeonato')"), "tela de campeonatos")

    # excluir evento
    pg.click(".tabs >> text=Eventos"); pg.click(".row-link")
    pg.wait_for_selector("h1:has-text('Editar evento')")
    pg.click("button:has-text('Excluir evento')"); pg.click("button:has-text('Confirmar exclusão')")
    pg.wait_for_selector("text=Nenhum evento cadastrado")
    ok(DB["public_events"] == [], "evento excluído")

    # celular
    mob = ctx.new_page(); mob.set_viewport_size({"width": 390, "height": 844})
    for path in ("/eventos", "/eventos/novo", "/equipes"):
        mob.goto(BASE + path); mob.wait_for_timeout(500)
        ov = mob.evaluate("document.documentElement.scrollWidth - innerWidth")
        ok(ov <= 0, f"celular {path}: sem rolagem lateral ({ov})")
    mob.screenshot(path="adm-5-mobile-novo.png", full_page=True)
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
