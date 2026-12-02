import { useState } from "react";
import { Link } from "react-router";
import "./CookieNotice.css";

const KEY = "gk-aviso-cookies";
const VERSION = "2026-12-02";

/** O site não usa cookies opcionais, então não há o que aceitar ou recusar: só um aviso, mostrado uma vez. */
function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === VERSION;
  } catch {
    return false;
  }
}

export function CookieNotice() {
  const [open, setOpen] = useState(() => !seen());
  if (!open) return null;
  return (
    <aside className="cookie-notice" aria-label="Aviso de cookies">
      <p>
        Este site não usa cookies de rastreamento nem de publicidade. Guardamos só o necessário para ele funcionar.{" "}
        <Link to="/cookies">Política de cookies</Link>
      </p>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => {
          try {
            localStorage.setItem(KEY, VERSION);
          } catch {
            /* navegador sem armazenamento: o aviso volta na próxima visita */
          }
          setOpen(false);
        }}
      >
        Entendi
      </button>
    </aside>
  );
}
