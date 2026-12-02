import { createContext, useContext, useEffect, useState } from "react";
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider, useParams } from "react-router";
import { supabase } from "../lib/sb";
import { Events } from "./Events";
import { EventForm } from "./EventForm";
import { Registry, TEAM_CONFIG, CHAMP_CONFIG } from "./Registry";
import { Orders } from "./Orders";
import { OrderDetail } from "./OrderDetail";
import { Settings } from "./Settings";
import { Content } from "./Content";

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
          { path: "/configuracoes", element: <Settings /> },
          { path: "/conteudo", element: <Content /> },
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
  return (
    <div className="app">
      <header className="topbar">
        <p className="brand"><strong>GK</strong> Admin</p>
        <nav className="tabs" aria-label="Módulos">
          <NavLink to="/pedidos">Pedidos</NavLink>
          <NavLink to="/eventos">Eventos</NavLink>
          <NavLink to="/equipes">Equipes</NavLink>
          <NavLink to="/campeonatos">Campeonatos</NavLink>
          <NavLink to="/conteudo">Conteúdo do site</NavLink>
          <NavLink to="/configuracoes">Configurações</NavLink>
        </nav>
        <div className="topbar-end">
          <RebuildButton />
          <span className="who" title={email}>{email}</span>
          <button type="button" className="btn-quiet" onClick={() => void supabase?.auth.signOut()}>Sair</button>
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
    </div>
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
