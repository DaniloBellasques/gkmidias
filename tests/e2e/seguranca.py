"""Teste E do briefing: segurança, contra o banco real das migrações (RLS, GRANTs, políticas do Storage).
Cada tentativa é feita como um papel diferente: visitante (sem login), usuário logado fora da equipe,
operadora (Ana Clara) e responsável (Kaique)."""
import base64, glob, json, re, subprocess, sys, urllib.request, urllib.error
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
from sessao import token, login

API, STUDIO = "http://localhost:54400", "http://localhost:5190"
PSQL = ["psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-At", "-v", "ON_ERROR_STOP=1"]
errors = []

def ok(c, m):
    print(("ok   " if c else "FALHA"), m)
    if not c: errors.append(m)

def sql(q):
    r = subprocess.run(PSQL + ["-c", q], capture_output=True, text=True)
    if r.returncode: raise RuntimeError(r.stderr)
    return r.stdout.strip()

def call(method, path, who=None, body=None, headers=None, raw=None, ctype="application/json"):
    h = {"apikey": "teste", "content-type": ctype, **(headers or {})}
    if who: h["authorization"] = f"Bearer {token(who)}"
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(API + path, data=data, method=method, headers=h)
    try:
        r = urllib.request.urlopen(req)
        txt = r.read().decode()
        return r.status, (json.loads(txt) if txt else None), dict(r.headers)
    except urllib.error.HTTPError as e:
        txt = e.read().decode()
        return e.code, (json.loads(txt) if txt else None), dict(e.headers)

def changed(h):
    return h.get("content-range", h.get("Content-Range", "*/0")).split("/")[-1]

media_id = sql("select id from media_assets where in_portfolio limit 1")

print("== editar conteúdo sem login e como usuário comum")
for who, label in ((None, "visitante"), ("visitante", "logado fora da equipe"), ("ana", "operadora (Ana Clara)")):
    s, _, h = call("PATCH", "/rest/v1/site_texts?key=eq.hero_title", who, {"value": "invadido"}, {"prefer": "count=exact"})
    s2, _, h2 = call("POST", "/rest/v1/site_texts", who, {"key": "hero_title", "value": "invadido"})
    ok(s2 >= 400 and changed(h) == "0", f"{label} não altera textos do site ({s2})")
    s, _, h = call("PATCH", "/rest/v1/catalog_items?slug=eq.video-do-jogo", who, {"unit_cents": 1}, {"prefer": "count=exact"})
    ok(changed(h) == "0" or s >= 400, f"{label} não altera preços")
ok(sql("select count(*) from site_texts where value = 'invadido'") == "0" and sql("select unit_cents from catalog_items where slug = 'video-do-jogo'") == "6000", "nada foi alterado no banco")
for who, label in ((None, "visitante"), ("visitante", "logado fora da equipe")):
    s, _, h = call("PATCH", f"/rest/v1/media_assets?id=eq.{media_id}", who, {"is_public": False}, {"prefer": "count=exact"})
    ok(changed(h) == "0" or s >= 400, f"{label} não despublica fotos")
    s, b, _ = call("POST", "/storage/v1/object/media/portfolio/invasao.jpg", who, raw=b"\xff\xd8\xff", ctype="image/jpeg")
    ok(s >= 400, f"{label} não envia arquivo ao bucket público ({s})")
    s, b, _ = call("POST", "/storage/v1/object/privado/home/invasao.jpg", who, raw=b"\xff\xd8\xff", ctype="image/jpeg")
    ok(s >= 400, f"{label} não envia arquivo ao bucket privado ({s})")
    s, b, _ = call("GET", "/rest/v1/orders?select=id", who)
    ok(s >= 400 or b == [], f"{label} não lê pedidos")
    s, b, _ = call("GET", "/rest/v1/customers?select=id", who)
    ok(s >= 400 or b == [], f"{label} não lê clientes")
    s, b, _ = call("GET", "/rest/v1/settings?select=pix_key", who)
    ok(s >= 400 or b == [], f"{label} não lê a chave Pix")

print("\n== fotografias privadas")
s, _, _ = call("POST", "/storage/v1/object/privado/home/privada-teste.jpg", "kaique", raw=open(glob.glob("/home/claude/gk/apps/site/public/fotos/r/jogo-goleiro-448.webp")[0] if glob.glob("/home/claude/gk/apps/site/public/fotos/r/jogo-goleiro-448.webp") else "/home/claude/gk/apps/site/public/og-padrao.jpg", "rb").read(), ctype="image/jpeg")
ok(s == 200, "responsável envia rascunho ao bucket privado")
s, b, _ = call("POST", "/rest/v1/media_assets", "kaique", {"kind": "photo", "storage_path": "home/privada-teste.jpg", "storage_bucket": "privado", "is_public": False, "alt": "privada", "section": "home"}, {"prefer": "return=representation"})
ok(s == 201, "cadastro do rascunho")
for path in ("/storage/v1/object/public/privado/home/privada-teste.jpg", "/storage/v1/object/public/media/home/privada-teste.jpg"):
    s, _, _ = call("GET", path)
    ok(s >= 400, f"visitante não abre o rascunho por URL pública ({s})")
s, b, _ = call("POST", "/storage/v1/object/sign/privado", None, {"expiresIn": 60, "paths": ["home/privada-teste.jpg"]})
ok(b and b[0]["signedURL"] is None, "visitante não consegue URL assinada do rascunho")
s, b, _ = call("POST", "/storage/v1/object/sign/privado", "visitante", {"expiresIn": 60, "paths": ["home/privada-teste.jpg"]})
ok(b and b[0]["signedURL"] is None, "logado fora da equipe não consegue URL assinada")
s, b, _ = call("POST", "/storage/v1/object/sign/privado", "ana", {"expiresIn": 60, "paths": ["home/privada-teste.jpg"]})
ok(b and b[0]["signedURL"], "equipe vê o rascunho por URL assinada de validade curta")
s, b, _ = call("GET", "/rest/v1/media_assets?select=id&storage_bucket=eq.privado")
ok(b == [], "visitante não lista fotos privadas")
s, b, _ = call("PATCH", "/rest/v1/media_assets?storage_path=eq.home/privada-teste.jpg", "kaique", {"is_public": True}, {"prefer": "count=exact"})
ok(s >= 400 and "media_public_bucket" in json.dumps(b), "foto não vira pública enquanto o arquivo estiver no bucket privado")
s, b, _ = call("POST", "/storage/v1/object/media/home/pagina.html", "kaique", raw=b"<script>alert(1)</script>", ctype="text/html")
ok(s >= 400, f"Storage recusa arquivo que não é imagem (HTML) mesmo para a equipe ({s})")

print("\n== preços, pagamentos e agendamentos")
vid = sql("select id from catalog_items where slug = 'video-do-jogo'")
day = (date.today() + timedelta(days=21)).isoformat()
payload = {"date": day, "format": "package", "athletes": 1, "acceptTerms": True,
           "game": {"sport": "Futsal", "category": "Sub-13", "team": "Time Seguro", "championship": "Copa", "venueName": "Ginásio", "address": "Rua Segura, 10 - Centro", "startTime": "10:00"},
           "cart": [{"itemId": vid, "quantity": 1, "athletes": 1, "unitCents": 1, "amount": 1, "total": 1}],
           "contact": {"name": "Teste Segurança", "whatsapp": "11955554444"}, "total": 1, "deposit": 1}
s, b, _ = call("POST", "/rest/v1/rpc/create_booking_request", None, {"payload": payload}, {"x-test-ip": "192.0.2.77"})
ok(s == 200 and b["quote"]["total"] == 6000 and b["quote"]["deposit"] == 1800, f"valores enviados pelo navegador são ignorados: total {b and b['quote']['total']}")
code = b["code"]
s, b2, _ = call("POST", "/rest/v1/rpc/create_booking_request", None, {"payload": payload}, {"x-test-ip": "192.0.2.77"})
ok(s >= 400 and "já enviou uma solicitação" in json.dumps(b2, ensure_ascii=False), "o mesmo pedido não entra duas vezes")
oid = sql(f"select id from orders where code = '{code}'")
sql(f"update orders set travel_status = 'ok' where id = '{oid}'")
s, _, _ = call("POST", "/rest/v1/rpc/approve_order_date", "kaique", {"p_order_id": oid, "p_staff_ids": ["bbbbbbbb-0000-4000-8000-000000000001"]})
ok(s == 200, "responsável aprova a data")
s, _, _ = call("POST", "/rest/v1/rpc/register_manual_payment", "ana", {"p_order_id": oid, "p_kind": "deposit", "p_amount_cents": 1800, "p_note": "tentativa da operadora"})
ok(s >= 400, "operadora não registra pagamento")
s, _, _ = call("POST", "/rest/v1/rpc/register_manual_payment", "kaique", {"p_order_id": oid, "p_kind": "deposit", "p_amount_cents": 1800, "p_note": "Pix conferido (teste)"})
ok(s == 200, "responsável confirma o sinal")
s, b, _ = call("POST", "/rest/v1/rpc/register_manual_payment", "kaique", {"p_order_id": oid, "p_kind": "deposit", "p_amount_cents": 1800, "p_note": "clique duplo (teste)"})
ok(s >= 400 and "já foi confirmado" in json.dumps(b, ensure_ascii=False), "sinal não é confirmado duas vezes")
s, b, _ = call("POST", "/rest/v1/rpc/register_manual_payment", "kaique", {"p_order_id": oid, "p_kind": "balance", "p_amount_cents": 999999, "p_note": "valor errado (teste)"})
ok(s >= 400, "pagamento acima do que falta é recusado")
s, b, _ = call("POST", "/rest/v1/rpc/confirm_provider_payment", None, {"p_provider": "x", "p_event_id": "1", "p_provider_payment_id": "1", "p_amount_cents": 1, "p_payload": {}})
ok(s >= 400, "webhook interno não é chamável pela API pública")

print("\n== políticas e credenciais")
ok(sql("select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity") == "0", "RLS ligado em todas as tabelas")
ok(sql("select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')") == "0", "funções com privilégio elevado têm search_path fixo")
leaks = []
for d in ("/tmp/site-e2e", "/tmp/admin-e2e", "/home/claude/gk/apps/site/dist", "/home/claude/gk/apps/admin/dist"):
    for f in glob.glob(f"{d}/**/*.js", recursive=True) + glob.glob(f"{d}/**/*.html", recursive=True):
        t = open(f, errors="ignore").read()
        # chaves de verdade (não o nome dentro da biblioteca do Supabase): sb_secret_xxxx ou JWT com papel service_role
        jwts = re.findall(r"eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]+", t)
        roles = [json.loads(base64.urlsafe_b64decode(j + "==")).get("role") for j in jwts]
        if re.search(r"sb_secret_[A-Za-z0-9]{8,}", t) or "service_role" in roles or re.search(r"api\.netlify\.com/build_hooks/[a-f0-9]{8,}", t): leaks.append(f)
ok(not leaks, f"nenhuma credencial privada nos builds {leaks}")
tracked = subprocess.run(["git", "-C", "/home/claude/gk", "ls-files"], capture_output=True, text=True).stdout.split()
ok(not [t for t in tracked if "/.env" in "/" + t and not t.endswith(".env.example")], "nenhum .env no repositório (só .env.example)")

print("\n== Studio: acesso e upload malicioso")
with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(); login(c, "visitante"); pg = c.new_page(); pg.goto(STUDIO + "/site/textos")
    pg.wait_for_selector("text=não está cadastrado na equipe", timeout=10000)
    ok(pg.locator("nav#sidebar").count() == 0, "logado fora da equipe não entra no Studio")
    c.close()
    c = b.new_context(); pg = c.new_page(); pg.goto(STUDIO + "/site/home")
    pg.wait_for_selector("h1:has-text('Entrar no GK Studio')")
    ok(pg.locator("nav#sidebar").count() == 0, "sem login, o Studio mostra só a tela de entrada")
    c.close()
    c = b.new_context(); login(c, "ana"); pg = c.new_page(); pg.goto(STUDIO + "/site/textos")
    pg.wait_for_selector("text=Só o responsável altera os textos")
    ok(pg.locator("button:has-text('Salvar textos')").count() == 0, "operadora vê os textos, mas não salva")
    pg.goto(STUDIO + "/site/portfolio"); pg.wait_for_selector("h2:has-text('Fotos do portfólio')")
    fake = "/tmp/gk-falsa.jpg"; open(fake, "wb").write(b"<html><script>alert(1)</script></html>")
    pg.set_input_files("input[aria-label='Escolher fotos']", fake)
    pg.wait_for_selector(".job.is-erro", timeout=15000)
    ok("não é uma imagem válida" in pg.inner_text(".job.is-erro"), "arquivo disfarçado de foto é recusado antes do envio")
    c.close()
    b.close()

print("\n" + ("TODOS OS TESTES PASSARAM" if not errors else f"{len(errors)} FALHA(S): {errors}"))
sys.exit(1 if errors else 0)
