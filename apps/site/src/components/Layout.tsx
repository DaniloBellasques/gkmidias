import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { waLink } from "@gk/core";
import { getSettings, getSiteTexts, mediaUrl, type PublicSettings } from "../lib/api";
import { content } from "../content";
import { CookieNotice } from "./CookieNotice";
import "./Layout.css";

export function useSettings() {
  const [s, setS] = useState<PublicSettings | null>(null);
  useEffect(() => {
    void getSettings().then((r) => r.ok && setS(r.data));
  }, []);
  return s;
}

/**
 * Logo oficial da GK Mídias (arquivo enviado pelo cliente em 02/12/2026), sempre sobre uma placa clara:
 * as letras são azul-marinho e sumiriam no fundo escuro do site. Cores e proporções não são alteradas.
 * Se o Kaique enviar outra logo pelo GK Studio, ela substitui esta sem novo deploy.
 */
export function BrandLogo({ settings, size = "header" }: { settings: PublicSettings | null; size?: "header" | "footer" }) {
  const custom = settings?.logoPath ? mediaUrl(settings.logoPath) : null;
  return (
    <span className={`brand-plate brand-${size}`}>
      {custom ? (
        <img src={custom} alt="GK Mídias" className="brand-img" decoding="async" />
      ) : (
        <picture>
          <source type="image/webp" srcSet="/marca/logo-gk-midias-288.webp 288w, /marca/logo-gk-midias.webp 657w" sizes={size === "header" ? "88px" : "180px"} />
          <img src="/marca/logo-gk-midias-288.png" srcSet="/marca/logo-gk-midias-288.png 288w, /marca/logo-gk-midias.png 657w" sizes={size === "header" ? "88px" : "180px"}
            width={288} height={166} alt="GK Mídias" className="brand-img" decoding="async" fetchPriority={size === "header" ? "high" : "auto"} />
        </picture>
      )}
    </span>
  );
}

function useTexts() {
  const [t, setT] = useState<Record<string, string>>(content.texts);
  useEffect(() => { void getSiteTexts().then((r) => r.ok && setT((x) => ({ ...x, ...r.data }))); }, []);
  return t;
}

export function Layout() {
  const settings = useSettings();
  const [menu, setMenu] = useState(false);
  const [solid, setSolid] = useState(false);
  const loc = useLocation();

  useEffect(() => setMenu(false), [loc.pathname, loc.hash]);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const banlek = settings?.banlekUrl;
  const texts = useTexts();

  return (
    <>
      <a href="#conteudo" className="skip">
        Pular para o conteúdo
      </a>
      <header className={`top ${solid || loc.pathname !== "/" ? "is-solid" : ""}`}>
        <div className="wrap top-inner">
          <Link to="/" className="brand-link" aria-label="GK Mídias — início">
            <BrandLogo settings={settings} />
          </Link>
          <button className="menu-btn" aria-expanded={menu} aria-controls="nav" onClick={() => setMenu((m) => !m)}>
            <span className="sr-only">Menu</span>
            <span className="menu-icon" aria-hidden="true" />
          </button>
          <nav id="nav" className={`nav ${menu ? "is-open" : ""}`} aria-label="Principal">
            <NavLink to="/eventos">Eventos</NavLink>
            <a href="/#portfolio">Portfólio</a>
            <a href="/#servicos">Serviços</a>
            <a href="/#sobre">Sobre</a>
            {banlek && (
              <a href={banlek} target="_blank" rel="noopener noreferrer">
                Fotos avulsas
              </a>
            )}
            <NavLink to="/agendar" className="btn btn-primary nav-cta">
              Solicitar orçamento
            </NavLink>
          </nav>
        </div>
      </header>
      <main id="conteudo">
        <Outlet />
      </main>
      <footer className="foot">
        <div className="wrap foot-inner">
          <div className="foot-brand">
            <Link to="/" className="brand-link" aria-label="GK Mídias — início"><BrandLogo settings={settings} size="footer" /></Link>
            <p className="t-body">{texts.footer_tagline}</p>
          </div>
          <nav className="foot-col" aria-label="Rodapé">
            <p className="t-caption">Navegar</p>
            <Link to="/eventos">Eventos e galerias</Link>
            <a href="/#portfolio">Portfólio</a>
            <a href="/#servicos">Serviços</a>
            <a href="/#sobre">Sobre</a>
            <Link to="/agendar">Solicitar orçamento</Link>
            <Link to="/autorizacao">Autorização de imagem</Link>
            {banlek && <a href={banlek} target="_blank" rel="noopener noreferrer">Fotos avulsas</a>}
          </nav>
          {(settings?.whatsapp || settings?.instagram || settings?.email || settings?.tiktok || settings?.youtubeUrl || settings?.facebookUrl) && (
          <div className="foot-col">
            <p className="t-caption">Contato</p>
            {settings?.whatsapp && <a href={waLink(settings.whatsapp, "Olá, GK Mídias!")} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            {settings?.instagram && (
              <a href={`https://instagram.com/${settings.instagram.replace(/^@/, "")}`} target="_blank" rel="noopener noreferrer">Instagram</a>
            )}
            {settings?.tiktok && <a href={`https://www.tiktok.com/@${settings.tiktok}`} target="_blank" rel="noopener noreferrer">TikTok</a>}
            {settings?.youtubeUrl && <a href={settings.youtubeUrl} target="_blank" rel="noopener noreferrer">YouTube</a>}
            {settings?.facebookUrl && <a href={settings.facebookUrl} target="_blank" rel="noopener noreferrer">Facebook</a>}
            {settings?.email && <a href={`mailto:${settings.email}`}>{settings.email}</a>}
          </div>
          )}
          <nav className="foot-col" aria-label="Documentos legais">
            <p className="t-caption">Legal</p>
            <Link to="/termos">Termos de serviço</Link>
            <Link to="/pagamentos">Pagamentos e cancelamento</Link>
            <Link to="/privacidade">Política de privacidade</Link>
            <Link to="/cookies">Política de cookies</Link>
          </nav>
          <p className="foot-legal">
            Seus dados são usados só para agendamentos, pagamentos e autorizações, conforme a LGPD. Para acesso, correção ou exclusão,
            veja a <Link to="/privacidade">Política de privacidade</Link>.
          </p>
          <p className="foot-credit">Desenvolvido por <a href="https://instagram.com/okamicreativebr" target="_blank" rel="noopener noreferrer">OKAMI</a></p>
        </div>
      </footer>
      <CookieNotice />
    </>
  );
}
