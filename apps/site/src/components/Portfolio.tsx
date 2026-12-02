import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { MediaFrame } from "./MediaFrame";
import { Chalk } from "./Chalk";
import type { MediaAsset } from "../lib/api";
import "./Portfolio.css";

export interface PortfolioItem {
  id: string;
  media?: MediaAsset;
  aspect: number;
  sport: string | null;
  event: string | null;
  athlete: string | null;
  caption: string | null;
  slot?: string;
}

type Sel = "event" | "athlete";
const ARTS = ["box", "circle", "corner", "goal", "arc", "line"] as const;

/** Uma peça do mosaico. Na alvenaria, a proporção real da foto define a altura. */
function Tile({ it, i, className = "", onOpen }: { it: PortfolioItem; i: number; className?: string; onOpen: () => void }) {
  return (
    <div className={`expo-item ${className}`} style={{ viewTransitionName: `pf-${it.id}`, ["--ar" as string]: String(it.aspect) }}>
      <button className="expo-thumb" data-pf-id={it.id} onClick={onOpen} aria-label={`Ampliar: ${it.caption ?? it.media?.alt ?? it.slot ?? "foto"}`}>
        <MediaFrame
          media={it.media}
          slot={it.slot}
          art={ARTS[i % ARTS.length]}
          sizes={className.includes("is-feature") ? "(max-width: 768px) 100vw, 60vw" : "(max-width: 600px) 50vw, (max-width: 1100px) 33vw, 25vw"}
        />
        {it.media?.kind === "video" && (
          <span className="expo-play" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M9 7v10l8-5z" /></svg>
          </span>
        )}
        {(it.caption || it.event || it.sport) && (
          <span className="expo-cap">
            {it.caption && <strong>{it.caption}</strong>}
            <span className="t-caption">{[it.sport, it.event, it.athlete].filter(Boolean).join(" / ")}</span>
          </span>
        )}
      </button>
    </div>
  );
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Troca de filtro com View Transitions quando o navegador tem; sem ela, troca direta. */
function withTransition(fn: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !reduced()) d.startViewTransition(() => flushSync(fn));
  else fn();
}

interface GalleryProps {
  items: PortfolioItem[];
  id?: string;
  kicker?: string;
  title?: string;
  intro?: string;
  emptyText?: string;
}

/** Galeria em mosaico. Os valores padrão são os do portfólio do início (comportamento inalterado). */
export function Portfolio({
  items,
  id = "portfolio",
  kicker = "Portfólio",
  title = "O jogo visto de perto.",
  intro = "Fotos e vídeos de partidas cobertas pela GK. Toque em qualquer imagem para ampliar.",
  emptyText = "As fotos dos últimos jogos entram aqui em breve.",
}: GalleryProps) {
  const [sport, setSport] = useState<string | null>(null);
  const [sel, setSel] = useState<Record<Sel, string | null>>({ event: null, athlete: null });
  const [open, setOpen] = useState<number | null>(null);

  const opts = useMemo(() => {
    const uniq = (k: "sport" | Sel) => [...new Set(items.map((i) => i[k]).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return { sport: uniq("sport"), event: uniq("event"), athlete: uniq("athlete") };
  }, [items]);

  const visible = useMemo(
    () => items.filter((i) => (!sport || i.sport === sport) && (!sel.event || i.event === sel.event) && (!sel.athlete || i.athlete === sel.athlete)),
    [items, sport, sel],
  );

  // destaque grande só quando a primeira foto tem resolução para ocupar ~60% da tela
  const first = visible[0];
  const lead = visible.length >= 3 && (!first?.media || (first.media.width ?? 0) >= 1600) ? 3 : 0;

  return (
    <section id={id} className="expo" aria-labelledby={`${id}-title`}>
      <Chalk variant="touchline" className="expo-chalk" />
      <div className="wrap">
        <header className="expo-head">
          <div>
            <p className="kicker">{kicker}</p>
            <h2 id={`${id}-title`} className="t-display">{title}</h2>
          </div>
          <p className="t-body expo-intro">{intro}</p>
        </header>

        {(opts.sport.length > 1 || opts.event.length > 0 || opts.athlete.length > 0) && (
          <div className="expo-filters" role="group" aria-label="Filtrar portfólio">
            {opts.sport.length > 1 && (
              <div className="chips" role="radiogroup" aria-label="Modalidade">
                {[null, ...opts.sport].map((s) => (
                  <button key={s ?? "todas"} role="radio" aria-checked={sport === s} className={`chip ${sport === s ? "is-on" : ""}`} onClick={() => withTransition(() => setSport(s))}>
                    {s ?? "Todas"}
                  </button>
                ))}
              </div>
            )}
            {(["event", "athlete"] as Sel[]).map((k) =>
              opts[k].length > 0 ? (
                <label key={k} className="expo-select">
                  <span className="sr-only">{k === "event" ? "Evento" : "Atleta"}</span>
                  <select className="select" value={sel[k] ?? ""} onChange={(e) => withTransition(() => setSel((f) => ({ ...f, [k]: e.target.value || null })))}>
                    <option value="">{k === "event" ? "Todos os eventos" : "Todos os atletas"}</option>
                    {opts[k].map((o) => <option key={o}>{o}</option>)}
                  </select>
                </label>
              ) : null,
            )}
          </div>
        )}

        {visible.length === 0 ? (
          <p className="t-lead">{items.length === 0 ? emptyText : "Nenhuma foto com esses filtros."}</p>
        ) : (
          <div className="expo-grid">
            {lead > 0 && (
              <div className="expo-lead">
                {visible.slice(0, 3).map((it, i) => (
                  <Tile key={it.id} it={it} i={i} className={i === 0 ? "is-feature" : "is-side"} onOpen={() => setOpen(i)} />
                ))}
              </div>
            )}
            {visible.length > lead && (
              <div className="expo-masonry">
                {visible.slice(lead).map((it, j) => (
                  <Tile key={it.id} it={it} i={j + lead} onOpen={() => setOpen(j + lead)} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      {open !== null && <Lightbox items={visible} start={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function Lightbox({ items, start, onClose }: { items: PortfolioItem[]; start: number; onClose: () => void }) {
  const [i, setI] = useState(start);
  const dialog = useRef<HTMLDialogElement>(null);
  const figure = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  const item = items[i]!;
  const thumb = (id: string) => document.querySelector<HTMLElement>(`[data-pf-id="${CSS.escape(id)}"]`);

  // a foto cresce do próprio lugar no mosaico até a tela (FLIP com Web Animations)
  const flip = (from: DOMRect | undefined, back = false) => {
    const el = figure.current;
    if (!el || !from || reduced()) return Promise.resolve();
    const to = el.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const s = Math.max(0.05, Math.min(from.width / to.width, from.height / to.height));
    const kf = [{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.7 }, { transform: "none", opacity: 1 }];
    return el.animate(back ? kf.reverse() : kf, { duration: 520, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "both" }).finished;
  };

  useEffect(() => {
    dialog.current?.showModal();
    void flip(thumb(items[start]!.id)?.getBoundingClientRect());
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = async () => {
    await flip(thumb(item.id)?.getBoundingClientRect(), true).catch(() => {});
    dialog.current?.close();
    onClose();
    thumb(item.id)?.focus();
  };
  const step = (d: number) => setI((c) => (c + d + items.length) % items.length);

  return (
    <dialog
      ref={dialog}
      className="lb"
      aria-label="Imagem ampliada"
      onCancel={(e) => {
        e.preventDefault();
        void close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") step(1);
        if (e.key === "ArrowLeft") step(-1);
      }}
      onClick={(e) => e.target === dialog.current && void close()}
      onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        const a = touchX.current, b = e.changedTouches[0]?.clientX;
        if (a != null && b != null && Math.abs(b - a) > 48) step(b < a ? 1 : -1);
      }}
    >
      <div className="lb-inner">
        <div className="lb-figure" ref={figure} key={item.id}>
          <MediaFrame media={item.media} slot={item.slot} art="box" ratio={String(item.aspect)} eager videoAutoplay />
        </div>
        <div className="lb-bar">
          <div className="lb-caption">
            {item.caption && <p className="t-sub">{item.caption}</p>}
            <p className="t-caption">{[item.sport, item.event, item.athlete].filter(Boolean).join(" / ")}</p>
          </div>
          <p className="score lb-count" aria-live="polite">{String(i + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}</p>
          <div className="lb-nav">
            <button className="icon-btn" onClick={() => step(-1)} aria-label="Anterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
            <button className="icon-btn" onClick={() => step(1)} aria-label="Próxima"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg></button>
            <button className="icon-btn" onClick={() => void close()} aria-label="Fechar" autoFocus><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
