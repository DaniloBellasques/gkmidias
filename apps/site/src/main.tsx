import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider, ScrollRestoration, Outlet } from "react-router";
import "./styles/global.css";
import { Layout } from "./components/Layout";
import { Home } from "./pages/Home";

function Root() {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}

const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      {
        element: <Layout />,
        children: [
          { path: "/", element: <Home /> },
          { path: "/agendar", lazy: () => import("./pages/Agendar").then((m) => ({ Component: m.Agendar })) },
          { path: "/autorizacao", lazy: () => import("./pages/Autorizacao").then((m) => ({ Component: m.Autorizacao })) },
          { path: "/privacidade", lazy: () => import("./pages/Legal").then((m) => ({ Component: m.Privacidade })) },
          { path: "/termos", lazy: () => import("./pages/Legal").then((m) => ({ Component: m.Termos })) },
          { path: "/pagamentos", lazy: () => import("./pages/Legal").then((m) => ({ Component: m.Pagamentos })) },
          { path: "/cookies", lazy: () => import("./pages/Legal").then((m) => ({ Component: m.Cookies })) },
          { path: "/pedido/:code", lazy: () => import("./pages/Pedido").then((m) => ({ Component: m.Pedido })) },
          { path: "/eventos", lazy: () => import("./pages/Eventos").then((m) => ({ Component: m.Eventos })) },
          { path: "/eventos/:slug", lazy: () => import("./pages/Evento").then((m) => ({ Component: m.Evento })) },
          { path: "/equipes/:slug", lazy: () => import("./pages/Grupo").then((m) => ({ Component: () => <m.Grupo kind="equipe" /> })) },
          { path: "/campeonatos/:slug", lazy: () => import("./pages/Grupo").then((m) => ({ Component: () => <m.Grupo kind="campeonato" /> })) },
          { path: "*", element: <NotFound /> },
        ],
      },
    ],
  },
]);

function NotFound() {
  return (
    <div className="book wrap">
      <h1>Página não encontrada</h1>
      <p className="lead">
        Volte para o <a href="/">início</a> ou <a href="/agendar">agende um jogo</a>.
      </p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
