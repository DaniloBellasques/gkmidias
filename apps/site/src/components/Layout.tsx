import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { waLink } from "@gk/core";
import { getSettings, type PublicSettings } from "../lib/api";
import { CookieNotice } from "./CookieNotice";
import "./Layout.css";

export function useSettings() {
  const [s, setS] = useState<PublicSettings | null>(null);
  useEffect(() => {
    void getSettings().then((r) => r.ok && setS(r.data));
  }, []);
  return s;
}

export function Wordmark() {
  return (
    <Link to="/" className="wordmark" aria-label="GK Mídias — início">
      <span className="wm-gk">GK</span>
      <span className="wm-midias">Mídias</span>
    </Link>
  );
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

  return (
    <>
      <a href="#conteudo" className="skip">
        Pular para o conteúdo
      </a>
      <header className={`top ${solid || loc.pathname !== "/" ? "is-solid" : ""}`}>
        <div className="wrap top-inner">
          <Wordmark />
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
            <p className="foot-mark" aria-hidden="true">GK</p>
            <p className="t-body">Fotografia e produção audiovisual esportiva.</p>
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
          {(settings?.whatsapp || settings?.instagram || settings?.email) && (
          <div className="foot-col">
            <p className="t-caption">Contato</p>
            {settings?.whatsapp && <a href={waLink(settings.whatsapp, "Olá, GK Mídias!")} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
            {settings?.instagram && (
              <a href={`https://instagram.com/${settings.instagram.replace(/^@/, "")}`} target="_blank" rel="noopener noreferrer">Instagram</a>
            )}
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
        </div>
      </footer>
      <CookieNotice />
    </>
  );
}
