import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider, ScrollRestoration, Outlet } from "react-router";
import "./styles/global.css";
import { Layout } from "./components/Layout";
import { Home } from "./pages/Home";
import { Agendar } from "./pages/Agendar";
import { Autorizacao } from "./pages/Autorizacao";
import { Pedido } from "./pages/Pedido";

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
          { path: "/pedido/:code", element: <Pedido /> },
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
