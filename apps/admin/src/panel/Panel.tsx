import { createContext, useContext, useEffect, useState } from "react";
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider, useLocation, useParams } from "react-router";
import { supabase } from "../lib/sb";
import { Events } from "./Events";
import { EventForm } from "./EventForm";
import { Registry, TEAM_CONFIG, CHAMP_CONFIG } from "./Registry";
import { Orders } from "./Orders";
import { OrderDetail } from "./OrderDetail";
import { Settings } from "./Settings";
import { Agenda, Clients, Finance } from "./Business";
import { SITE_SECTIONS, SiteBrand, SiteGalleries, SiteHome, SiteOverview, SitePortfolio, SiteServices, SiteTeam, SiteTexts } from "./Site";
import { SITE_URL } from "../lib/sb";

/** Papel de quem está logado (owner = responsável). Ações sensíveis também são barradas no banco. */
const RoleContext = createContext<string | null>(null);
export const useRole = () => useContext(RoleContext);

/** Painel da equipe (só é montado depois do login e da confirmação de cadastro na equipe). */
export function Panel({ email }: { email: string }) {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => {
    void supabase!.auth.getUser().then(({ data }) =>
      data.user && supabase!.from("staff").select("role").eq("user_id", data.user.id).maybeSingle().then(({ data: s }) => setRole((s as { role: string } | null)?.role ?? null)),
    );
  }, []);
  const [router] = useState(() =>
    createBrowserRouter([
      {
        element: <Layout email={email} />,
        children: [
          { path: "/", element: <Navigate to="/pedidos" replace /> },
          { path: "/pedidos", element: <Orders /> },
          { path: "/pedidos/:id", element: <OrderDetailRoute /> },
          { path: "/agenda", element: <Agenda /> },
          { path: "/clientes", element: <Clients /> },
          { path: "/financeiro", element: <Finance /> },
          { path: "/site", element: <Navigate to="/site/visao-geral" replace /> },
          { path: "/site/visao-geral", element: <SiteOverview /> },
          { path: "/site/home", element: <SiteHome /> },
          { path: "/site/portfolio", element: <SitePortfolio /> },
          { path: "/site/galerias", element: <SiteGalleries /> },
          { path: "/site/equipe", element: <SiteTeam /> },
          { path: "/site/servicos", element: <SiteServices /> },
          { path: "/site/identidade", element: <SiteBrand /> },
          { path: "/site/textos", element: <SiteTexts /> },
          { path: "/site/contato", element: <Settings key="contato" part="contato" /> },
          { path: "/site/redes", element: <Settings key="redes" part="redes" /> },
          { path: "/site/comercial", element: <Settings key="comercial" part="comercial" /> },
          { path: "/site/deslocamento", element: <Settings key="deslocamento" part="deslocamento" /> },
          // endereços antigos do painel continuam funcionando
          { path: "/conteudo", element: <Navigate to="/site/visao-geral" replace /> },
          { path: "/configuracoes", element: <Navigate to="/site/comercial" replace /> },
          { path: "/eventos", element: <Events /> },
          { path: "/eventos/novo", element: <EventFormRoute /> },
          { path: "/eventos/:id", element: <EventFormRoute /> },
          { path: "/equipes", element: <Registry key="teams" config={TEAM_CONFIG} /> },
          { path: "/campeonatos", element: <Registry key="championships" config={CHAMP_CONFIG} /> },
          { path: "*", element: <Navigate to="/pedidos" replace /> },
        ],
      },
    ]),
  );
  return (
    <RoleContext.Provider value={role}>
      <RouterProvider router={router} />
    </RoleContext.Provider>
  );
}

/** Um formulário novo a cada evento (estado limpo ao trocar de evento ou ir para "novo"). */
function EventFormRoute() {
  const { id } = useParams();
  return <EventForm key={id ?? "novo"} />;
}

function OrderDetailRoute() {
  const { id } = useParams();
  return <OrderDetail key={id} />;
}

function Layout({ email }: { email: string }) {
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => setMenu(false), [loc.pathname]);
  return (
    <div className={`app ${menu ? "menu-open" : ""}`}>
      <header className="topbar">
        <button type="button" className="menu-btn" aria-expanded={menu} aria-controls="sidebar" onClick={() => setMenu(!menu)}>
          <span aria-hidden="true">☰</span> Menu
        </button>
        <StudioLogo />
        <div className="topbar-end">
          {SITE_URL && <a className="btn-quiet" href={SITE_URL} target="_blank" rel="noopener noreferrer">Visualizar site</a>}
          <RebuildButton />
          <span className="who" title={email}>{email}</span>
          <button type="button" className="btn-quiet" onClick={() => void supabase?.auth.signOut()}>Sair</button>
        </div>
      </header>
      <nav id="sidebar" className="sidebar" aria-label="Menu do GK Studio">
        <p className="side-group">Negócio</p>
        <NavLink to="/pedidos">Pedidos</NavLink>
        <NavLink to="/agenda">Agenda</NavLink>
        <NavLink to="/clientes">Clientes</NavLink>
        <NavLink to="/financeiro">Financeiro</NavLink>
        <p className="side-group">Eventos</p>
        <NavLink to="/eventos">Eventos e galerias</NavLink>
        <NavLink to="/equipes">Equipes</NavLink>
        <NavLink to="/campeonatos">Campeonatos</NavLink>
        <p className="side-group">Gerenciar Site</p>
        {SITE_SECTIONS.map((s) => <NavLink key={s.path} to={`/site/${s.path}`}>{s.label}</NavLink>)}
        <p className="side-foot">GK Studio · desenvolvido por OKAMI</p>
      </nav>
      <button type="button" className="scrim" aria-label="Fechar menu" tabIndex={-1} onClick={() => setMenu(false)} />
      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}

/** Logo oficial sobre placa clara (as letras são azul-marinho e a barra do Studio é escura). */
export function StudioLogo({ big }: { big?: boolean }) {
  return (
    <span className={`studio-logo ${big ? "is-big" : ""}`}>
      <span className="plate">
        <picture>
          <source type="image/webp" srcSet="/marca/logo-gk-midias-288.webp" />
          <img src="/marca/logo-gk-midias-288.png" width={288} height={166} alt="GK Mídias" />
        </picture>
      </span>
      <span className="studio-name">Studio</span>
    </span>
  );
}

/** Dispara a reconstrução do site (prévias de compartilhamento e sitemap) pela função site-rebuild. */
function RebuildButton() {
  const [state, setState] = useState<{ busy: boolean; msg: string | null }>({ busy: false, msg: null });
  return (
    <span className="rebuild">
      <button
        type="button"
        className="btn-quiet"
        disabled={state.busy}
        title="Atualiza as prévias de compartilhamento (WhatsApp, Google) depois de publicar ou editar eventos"
        onClick={async () => {
          setState({ busy: true, msg: null });
          const { data, error } = await supabase!.functions.invoke("site-rebuild", { method: "POST" });
          setState({ busy: false, msg: error ? "Não foi possível atualizar agora." : (data?.message ?? "Pedido enviado.") });
        }}
      >
        {state.busy ? "Enviando…" : "Atualizar prévias do site"}
      </button>
      {state.msg && <span className="rebuild-msg" role="status">{state.msg}</span>}
    </span>
  );
}
