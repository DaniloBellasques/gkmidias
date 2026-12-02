import type { ReactNode } from "react";
import { mediaUrl, type MediaAsset } from "../lib/api";
import "./PageBand.css";

/** Faixa de abertura das páginas internas: foto em grande formato, escurecida, com título e informações. */
export function PageBand({ kicker, title, children, media, fallbackImage = "/fotos/estadio-noite.jpg", actions }: {
  kicker?: ReactNode;
  title: string;
  children?: ReactNode;
  media?: MediaAsset | null;
  fallbackImage?: string;
  actions?: ReactNode;
}) {
  const bg = media?.kind === "photo" ? mediaUrl(media.storage_path) : media?.poster_path ? mediaUrl(media.poster_path) : fallbackImage;
  return (
    <header className="band">
      <div className="band-bg" aria-hidden="true">
        {bg && <img src={bg} alt="" fetchPriority="high" />}
      </div>
      <div className="wrap band-inner">
        {kicker && <p className="kicker band-kicker">{kicker}</p>}
        <h1 className="t-display band-title">{title}</h1>
        {children && <div className="band-meta">{children}</div>}
        {actions && <div className="band-actions">{actions}</div>}
      </div>
    </header>
  );
}
