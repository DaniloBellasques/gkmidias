import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { MediaFrame } from "./MediaFrame";
import { Chalk } from "./Chalk";
import { useParallax } from "../lib/reveal";
import type { HeroItem } from "../lib/media";
import "./HeroSlider.css";

const INTERVAL = 6500;

const SLOT_DESCRIPTIONS = [
  "Hero 1 — lance de ataque, horizontal, mín. 2400 px",
  "Hero 2 — comemoração de gol",
  "Hero 3 — equipe reunida antes do jogo",
  "Hero 4 — bastidor: fotógrafo em ação",
];

function useReducedMotion() {
  const [r, setR] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setR(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return r;
}

export function HeroSlider({ items, fallbackHeadline, tagline }: { items: HeroItem[]; fallbackHeadline: string; tagline: string }) {
  const slides: HeroItem[] = items.length
    ? items
    : SLOT_DESCRIPTIONS.map((d, i) => ({ id: `slot${i}`, headline: fallbackHeadline, caption: null, focal: [0.5, 0.5], media: null, slot: d }) as HeroItem & { slot: string });
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [hover, setHover] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const reduced = useReducedMotion();
  const photoRef = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  useParallax(photoRef, 40);

  const running = count > 1 && !reduced && !hover && !userPaused && !hidden;

  const go = useCallback(
    (to: number) => {
      if (count < 2) return;
      setIndex((cur) => {
        const next = ((to % count) + count) % count;
        if (next !== cur) setPrev(cur);
        return next;
      });
    },
    [count],
  );

  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => go(index + 1), INTERVAL);
    return () => clearTimeout(t);
  }, [running, index, go]);

  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  const cur = slides[index]!;
  const next = slides[(index + 1) % count]!;
  const slotOf = (s: HeroItem) => (s as HeroItem & { slot?: string }).slot;

  return (
    <section
      className={`hero ${reduced ? "is-reduced" : ""}`}
      aria-roledescription="carrossel"
      aria-label="Trabalhos da GK Mídias"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(index + 1);
        if (e.key === "ArrowLeft") go(index - 1);
      }}
      onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        const a = touchX.current, b = e.changedTouches[0]?.clientX;
        if (a != null && b != null && Math.abs(b - a) > 48) go(index + (b < a ? 1 : -1));
        touchX.current = null;
      }}
    >
      <Chalk variant="halfway" className="hero-chalk is-in" />

      <div className="hero-photo cut" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
        <div className="hero-parallax" ref={photoRef}>
          {slides.map((s, i) => (
            <div
              key={s.id}
              className={`hero-slide ${i === index ? "is-active" : ""} ${i === prev ? "is-prev" : ""}`}
              aria-hidden={i !== index}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} de ${count}`}
            >
              <MediaFrame media={s.media} slot={slotOf(s)} art={(["box", "circle", "goal", "corner"] as const)[i % 4]} focalX={s.focal[0]} focalY={s.focal[1]} eager={i === 0} />
            </div>
          ))}
        </div>
        <div className="hero-grade" aria-hidden="true" />
      </div>

      {count > 1 && (
        <button className="hero-next" onClick={() => go(index + 1)} aria-label="Ver próximo slide">
          <span className="hero-next-media">
            <MediaFrame key={next.id} media={next.media} slot={slotOf(next) ? "Próxima foto" : undefined} art="arc" focalX={next.focal[0]} focalY={next.focal[1]} />
          </span>
          <span className="hero-next-label t-caption">Próximo</span>
        </button>
      )}

      <div className="hero-copy">
        <h1 className="t-hero hero-title" key={`${cur.id}-h`}>
          {cur.headline}
        </h1>
        <p className="hero-tag t-lead">{tagline}</p>
        <div className="hero-ctas">
          <Link to="/agendar" className="btn btn-primary">Agendar jogo</Link>
          <a href="#portfolio" className="btn btn-ghost">Ver portfólio</a>
        </div>
      </div>

      <div className="hero-rail">
        <p className="hero-count score" aria-live="polite">
          <span className="now">{String(index + 1).padStart(2, "0")}</span>
          <span className="of"> / {String(count).padStart(2, "0")}</span>
        </p>
        {count > 1 && (
          <div className="hero-dots" role="tablist" aria-label="Escolher slide">
            {slides.map((s, i) => (
              <button
                key={s.id}
                role="tab"
                aria-selected={i === index}
                aria-label={`Slide ${i + 1}`}
                className={`hero-dot ${i === index ? "is-active" : ""} ${running && i === index ? "is-running" : ""}`}
                style={{ ["--dur" as string]: `${INTERVAL}ms` }}
                onClick={() => go(i)}
              >
                <span />
              </button>
            ))}
          </div>
        )}
        <p className="hero-caption t-caption" key={`${cur.id}-c`}>{cur.caption ?? (slotOf(cur) ? "Legenda do jogo: categoria / campeonato" : "")}</p>
        {count > 1 && (
          <div className="hero-ctrl">
            <button className="icon-btn" onClick={() => go(index - 1)} aria-label="Slide anterior">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <button className="icon-btn" onClick={() => go(index + 1)} aria-label="Próximo slide">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
            </button>
            <button className="icon-btn" onClick={() => setUserPaused((p) => !p)} aria-pressed={userPaused} aria-label={userPaused ? "Retomar troca automática" : "Pausar troca automática"}>
              {userPaused ? <svg viewBox="0 0 24 24" aria-hidden="true"><path className="fill" d="M8 5v14l11-7z" /></svg> : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6v12M15 6v12" /></svg>}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
