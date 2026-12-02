"""Foto enviada pelo GK Studio aparece no site, sem publicar de novo.

Grava no banco exatamente o que o Studio grava ao enviar uma foto (media_assets + hero_slides /
in_portfolio / team_members.photo_media_id) e abre o site: a foto tem de aparecer na abertura,
no portfólio e na equipe, com o endereço do Storage, sem tirar as fotos que já estavam lá; e a foto
tirada do portfólio some do site. Depois desfaz tudo.
Pré-requisitos: os mesmos de contratacao.py (banco, ponte e preview na porta 5177).
"""
import subprocess, sys
from playwright.sync_api import sync_playwright

SITE = "http://localhost:5177"
STORAGE = "http://localhost:54400/storage/v1/object/public/media/"
PSQL = ["runuser", "-u", "postgres", "--", "psql", "-h", "/tmp", "-p", "54330", "-U", "postgres", "-d", "gk", "-qAt", "-v", "ON_ERROR_STOP=1"]
falhas = 0
GOLEIRO = "Goleiro de futsal em posição de defesa, de uniforme vermelho, diante da rede"

def sql(q):
    return subprocess.run(PSQL + ["-c", q], check=True, capture_output=True, text=True).stdout.strip()

def ok(cond, msg):
    global falhas
    print(("ok    " if cond else "FALHA ") + msg)
    if not cond: falhas += 1

ENVIO = """
with m as (insert into media_assets (kind, storage_path, width, height, alt, is_public, variants)
           values ('photo', 'home/t-abertura.jpg', 2400, 1600, 'Teste: abertura enviada pelo Studio', true, '{640,1280}') returning id)
insert into hero_slides (media_id, headline, sort) select id, 'Teste', -1 from m;
insert into media_assets (kind, storage_path, width, height, alt, is_public, in_portfolio, variants, sort)
  values ('photo', 'portfolio/t-portfolio.jpg', 2400, 1600, 'Teste: portfólio enviado pelo Studio', true, true, '{640,1280}', -1),
         ('photo', 'portfolio/t-oculta.jpg', 2400, 1600, 'Teste: sem autorização', false, true, '{640,1280}', -1),
         ('photo', 'equipe/t-ana.jpg', 1600, 2400, 'Teste: Ana Clara pelo Studio', true, false, '{640,1280}', 0);
update team_members set photo_media_id = (select id from media_assets where storage_path = 'equipe/t-ana.jpg') where name = 'Ana Clara';
"""
DESFAZ = """
update media_assets set in_portfolio = true where storage_path = '/fotos/jogo-goleiro.jpg';
update team_members set photo_media_id = (select id from media_assets where storage_path = '/fotos/ana-clara-lente.jpg') where name = 'Ana Clara';
delete from hero_slides where headline = 'Teste';
delete from media_assets where storage_path like 'home/t-%' or storage_path like 'portfolio/t-%' or storage_path like 'equipe/t-%';
"""

sql(DESFAZ)
sql(ENVIO)
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        for label, vw in (("desktop", 1440), ("celular", 390)):
            pg = b.new_page(viewport={"width": vw, "height": 860})
            pg.goto(SITE + "/", wait_until="networkidle")
            pg.wait_for_timeout(1500)
            def src(alt):
                el = pg.locator(f"img[alt='{alt}']")
                return el.first.get_attribute("src") if el.count() else None
            a = src("Teste: abertura enviada pelo Studio")
            ok(bool(a) and a.startswith(STORAGE + "home/t-abertura"), f"[{label}] abertura mostra a foto do Studio: {a}")
            sizes = pg.locator("img[alt='Teste: abertura enviada pelo Studio']").first.get_attribute("srcset") or ""
            ok("t-abertura-640.jpg 640w" in sizes and "t-abertura-1280.jpg 1280w" in sizes, f"[{label}] abertura com as versões 640 e 1280")
            port = src("Teste: portfólio enviado pelo Studio")
            ok(bool(port) and port.startswith(STORAGE + "portfolio/t-portfolio"), f"[{label}] portfólio mostra a foto do Studio")
            ok(src("Teste: sem autorização") is None, f"[{label}] foto sem autorização não aparece")
            team = pg.evaluate("[...document.querySelectorAll('.team img')].map(i => i.getAttribute('src'))")
            ok(any(s and s.startswith(STORAGE + "equipe/t-ana") for s in team), f"[{label}] equipe mostra a nova foto da Ana Clara")
            ok(src(GOLEIRO) is not None, f"[{label}] fotos que já estavam no portfólio continuam lá")
            pg.wait_for_timeout(2500)
            n_hero = pg.locator(".hero2-slide img").count()
            ok(n_hero == 4, f"[{label}] abertura: a foto nova entra junto com as 3 que já estavam ({n_hero})")
            pg.close()
        # "Tirar do portfólio" no Studio
        sql("update media_assets set in_portfolio = false where storage_path = '/fotos/jogo-goleiro.jpg'")
        pg = b.new_page(viewport={"width": 1440, "height": 860})
        pg.goto(SITE + "/", wait_until="networkidle"); pg.wait_for_timeout(1500)
        ok(pg.locator(f"img[alt='{GOLEIRO}']").count() == 0, "foto tirada do portfólio no Studio some do site")
        pg.close()
        b.close()
finally:
    sql(DESFAZ)

print("\nTODOS OS TESTES PASSARAM" if not falhas else f"\n{falhas} FALHA(S)")
sys.exit(1 if falhas else 0)
