import { Cookies, Pagamentos, Privacidade, Termos } from "./pages/Legal";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider, ScrollRestoration, Outlet } from "react-router";
import "./styles/global.css";
import { Layout } from "./components/Layout";
import { Home } from "./pages/Home";
import { Agendar } from "./pages/Agendar";
import { Autorizacao } from "./pages/Autorizacao";
import { Pedido } from "./pages/Pedido";
import { Eventos } from "./pages/Eventos";
import { Evento } from "./pages/Evento";
import { Grupo } from "./pages/Grupo";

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
          { path: "/agendar", element: <Agendar /> },
          { path: "/autorizacao", element: <Autorizacao /> },
          { path: "/privacidade", element: <Privacidade /> },
          { path: "/termos", element: <Termos /> },
          { path: "/pagamentos", element: <Pagamentos /> },
          { path: "/cookies", element: <Cookies /> },
          { path: "/pedido/:code", element: <Pedido /> },
          { path: "/eventos", element: <Eventos /> },
          { path: "/eventos/:slug", element: <Evento /> },
          { path: "/equipes/:slug", element: <Grupo kind="equipe" /> },
          { path: "/campeonatos/:slug", element: <Grupo kind="campeonato" /> },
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
