import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { waLink } from "@gk/core";
import { PageBand } from "../components/PageBand";
import { Portfolio, type PortfolioItem } from "../components/Portfolio";
import { EventCard } from "../components/EventCard";
import { Share } from "../components/Share";
import { useSettings } from "../components/Layout";
import { fmtFull, getEvent, isUpcoming, listEvents, matchup, type PublicEvent } from "../lib/events";
import { abs, useHead } from "../lib/head";
import { mediaUrl, type MediaAsset } from "../lib/api";
import { useReveals } from "../lib/reveal";
import "./Eventos.css";

export function Evento() {
  const { slug = "" } = useParams();
  const settings = useSettings();
  const [state, setState] = useState<{ event: PublicEvent; media: MediaAsset[] } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [related, setRelated] = useState<PublicEvent[]>([]);

  useEffect(() => {
    setState(undefined);
    void getEvent(slug).then((r) => (r.ok ? setState(r.data) : setError(r.error)));
    void listEvents().then((r) => r.ok && setRelated(r.data));
  }, [slug]);
  useReveals([state]);

  const ev = state?.event;
  const vs = ev ? matchup(ev) : null;
  const description = ev
    ? [vs, ev.championship?.name, ev.city].filter(Boolean).join(" · ") + (ev.banlek_album_url ? ". Fotos à venda na Banlek." : ".")
    : undefined;

  useHead(
    ev
      ? {
          title: ev.title,
          description,
          image: ev.cover ? mediaUrl(ev.cover.storage_path) : "/fotos/estadio-noite.jpg",
          path: `/eventos/${ev.slug}`,
          jsonLd: {
            "@context": "https://schema.org",
            "@type": "SportsEvent",
            name: ev.title,
            startDate: ev.starts_at,
            sport: ev.sport ?? undefined,
            location: ev.venue_name ? { "@type": "Place", name: ev.venue_name, address: ev.city ?? undefined } : undefined,
            competitor: [ev.home, ev.away].filter(Boolean).map((t) => ({ "@type": "SportsTeam", name: t!.name })),
            image: ev.cover ? abs(mediaUrl(ev.cover.storage_path)) : undefined,
            organizer: { "@type": "Organization", name: "GK Mídias" },
          },
        }
      : state === null
        ? { title: "Evento não encontrado" }
        : null,
  );

  const items: PortfolioItem[] = useMemo(
    () =>
      (state?.media ?? []).map((m) => ({
        id: m.id,
        media: m,
        aspect: m.width && m.height ? m.width / m.height : 1.5,
        sport: null,
        event: null,
        athlete: m.athlete_label,
        caption: m.caption,
      })),
    [state],
  );

  const more = useMemo(() => {
    if (!ev) return [];
    const teams = new Set([ev.home?.slug, ev.away?.slug].filter(Boolean));
    const score = (e: PublicEvent) => (e.championship?.slug && e.championship.slug === ev.championship?.slug ? 2 : 0) + ([e.home?.slug, e.away?.slug].some((t) => t && teams.has(t)) ? 3 : 0);
    return related.filter((e) => e.slug !== ev.slug).sort((a, b) => score(b) - score(a)).slice(0, 3);
  }, [related, ev]);

  if (error) return <div className="wrap ev-page" style={{ paddingTop: 140 }}><p className="notice">Não foi possível carregar o evento agora.</p></div>;
  if (state === undefined) return <div className="band" aria-busy="true" />;
  if (state === null || !ev)
    return (
      <div className="wrap ev-page" style={{ paddingTop: 140 }}>
        <h1 className="t-display">Evento não encontrado</h1>
        <p className="t-lead">O link pode ter mudado. <Link className="link" to="/eventos">Veja todos os eventos</Link>.</p>
      </div>
    );

  const upcoming = isUpcoming(ev);
  const wa = settings?.whatsapp ? waLink(settings.whatsapp, `Olá, GK Mídias! Vi o evento "${ev.title}" no site.`) : null;

  return (
    <>
      <PageBand
        media={ev.cover}
        kicker={<><Link to="/eventos">Eventos</Link>{ev.championship && <> / <Link to={`/campeonatos/${ev.championship.slug}`}>{ev.championship.name}</Link></>}</>}
        title={ev.title}
        actions={
          <>
            {ev.banlek_album_url && (
              <a className="btn btn-primary" href={ev.banlek_album_url} target="_blank" rel="noopener noreferrer">Comprar minhas fotos</a>
            )}
            {items.length > 0 && <a className="btn btn-ghost" href="#galeria">Ver galeria</a>}
          </>
        }
      >
        {vs && <span className="evc-vs">{vs}</span>}
        <span>{fmtFull(ev.starts_at)}</span>
        {ev.sample && <span className="evc-sample">Exemplo</span>}
      </PageBand>

      <section className="wrap evp-info">
        <div className="reveal-up">
          <dl className="evp-facts">
            {ev.home && <div><dt className="t-caption">Equipe</dt><dd><Link to={`/equipes/${ev.home.slug}`}>{ev.home.name}</Link></dd></div>}
            {ev.away && <div><dt className="t-caption">Adversário</dt><dd><Link to={`/equipes/${ev.away.slug}`}>{ev.away.name}</Link></dd></div>}
            {ev.championship && <div><dt className="t-caption">Campeonato</dt><dd><Link to={`/campeonatos/${ev.championship.slug}`}>{ev.championship.name}{ev.championship.season ? ` ${ev.championship.season}` : ""}</Link></dd></div>}
            {(ev.sport || ev.category) && <div><dt className="t-caption">Modalidade</dt><dd>{[ev.sport, ev.category].filter(Boolean).join(", ")}</dd></div>}
            {(ev.venue_name || ev.city) && <div><dt className="t-caption">Local</dt><dd>{[ev.venue_name, ev.city].filter(Boolean).join(", ")}</dd></div>}
          </dl>
          {ev.description && <p className="t-lead" style={{ marginTop: 28 }}>{ev.description}</p>}
        </div>
        <aside className="evp-buy reveal-up" style={{ ["--d" as string]: "100ms" }}>
          {upcoming ? (
            <>
              <h2>As fotos saem depois do jogo</h2>
              <p className="t-body">Responsável por atleta menor de idade? Assine a autorização de imagem antes do jogo.</p>
              <Link className="btn btn-primary" to="/autorizacao">Autorizar imagem</Link>
            </>
          ) : ev.banlek_album_url ? (
            <>
              <h2>Compre suas fotos</h2>
              <p className="t-body">As fotos deste jogo estão à venda na Banlek. Lá você encontra as suas fotos e recebe os arquivos em alta.</p>
              <a className="btn btn-primary" href={ev.banlek_album_url} target="_blank" rel="noopener noreferrer">Abrir álbum na Banlek</a>
            </>
          ) : (
            <>
              <h2>Quer as fotos deste jogo?</h2>
              <p className="t-body">Fale com a GK pelo WhatsApp.</p>
              {wa && <a className="btn btn-primary" href={wa} target="_blank" rel="noopener noreferrer">Falar no WhatsApp</a>}
            </>
          )}
          <p className="t-caption" style={{ marginTop: 6 }}>Compartilhe com o time</p>
          <Share title={ev.title} path={`/eventos/${ev.slug}`} />
        </aside>
      </section>

      {items.length > 0 && (
        <Portfolio items={items} id="galeria" kicker="Galeria" title="Fotos do jogo." intro="Toque em uma foto para ampliar. Para comprar em alta, use o álbum na Banlek." />
      )}

      {more.length > 0 && (
        <section className="wrap evp-more">
          <h2 className="t-section">Outros jogos</h2>
          <div className="ev-grid">{more.map((e) => <EventCard key={e.id} e={e} />)}</div>
        </section>
      )}
    </>
  );
}
