import { useState } from "react";
import { abs } from "../lib/head";

/** Compartilhar sem rastreadores: compartilhamento nativo do aparelho, WhatsApp e copiar link. */
export function Share({ title, path }: { title: string; path: string }) {
  const [copied, setCopied] = useState(false);
  const url = abs(path) ?? path;
  const native = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <div className="share" role="group" aria-label="Compartilhar">
      {native && (
        <button className="btn btn-ghost" onClick={() => void navigator.share({ title, url }).catch(() => {})}>
          Compartilhar
        </button>
      )}
      <a className="btn btn-ghost" href={`https://wa.me/?text=${encodeURIComponent(`${title} — ${url}`)}`} target="_blank" rel="noopener noreferrer">
        Enviar no WhatsApp
      </a>
      <button
        className="btn btn-ghost"
        onClick={() =>
          void navigator.clipboard.writeText(url).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          })
        }
      >
        {copied ? "Link copiado" : "Copiar link"}
      </button>
    </div>
  );
}

