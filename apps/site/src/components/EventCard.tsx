import { Link } from "react-router";
import { MediaFrame } from "./MediaFrame";
import { fmtDay, fmtMonth, isUpcoming, matchup, type PublicEvent } from "../lib/events";
import "./EventCard.css";

/** Cartão de evento: data em placar, capa, confronto e situação das fotos. */
export function EventCard({ e, size = "md" }: { e: PublicEvent; size?: "md" | "lg" }) {
  const upcoming = isUpcoming(e);
  const vs = matchup(e);
  return (
    <article className={`evc evc-${size}`}>
      <Link to={`/eventos/${e.slug}`} className="evc-link">
        <span className="evc-media cut">
          <MediaFrame media={e.cover} slot={e.cover ? undefined : "Capa do evento"} art="circle" />
        </span>
        <span className="evc-date" aria-hidden="true">
          <span className="score evc-day">{fmtDay(e.starts_at)}</span>
          <span className="evc-month">{fmtMonth(e.starts_at)}</span>
        </span>
        <span className="evc-body">
          <span className="evc-tags">
            <span className={`evc-status ${upcoming ? "is-soon" : e.banlek_album_url ? "is-photos" : ""}`}>
              {upcoming ? "Próximo jogo" : e.banlek_album_url ? "Fotos à venda" : "Galeria"}
            </span>
            {e.sample && <span className="evc-sample">Exemplo</span>}
          </span>
          <h3 className="evc-title">{e.title}</h3>
          {vs && <span className="evc-vs">{vs}</span>}
          <span className="t-caption">{[e.sport, e.category, e.championship?.name].filter(Boolean).join(" / ")}</span>
        </span>
      </Link>
    </article>
  );
}
