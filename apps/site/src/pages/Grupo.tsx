import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { PageBand } from "../components/PageBand";
import { EventCard } from "../components/EventCard";
import { getChampionship, getTeam, isUpcoming, type PublicEvent } from "../lib/events";
import { useHead } from "../lib/head";
import { mediaUrl, type MediaAsset } from "../lib/api";
import "./Eventos.css";

interface Data {
  name: string;
  subtitle: string | null;
  description: string | null;
  instagram: string | null;
  cover: MediaAsset | null;
  events: PublicEvent[];
}

/** Página de equipe ou de campeonato: mesma estrutura, todos os jogos e galerias ligados a ela. */
export function Grupo({ kind }: { kind: "equipe" | "campeonato" }) {
  const { slug = "" } = useParams();
  const [data, setData] = useState<Data | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(undefined);
    if (kind === "equipe")
      void getTeam(slug).then((r) =>
        !r.ok ? setError(r.error) : setData(r.data && { name: r.data.team.name, subtitle: [r.data.team.sport, r.data.team.city].filter(Boolean).join(" · ") || null, description: r.data.team.description, instagram: r.data.team.instagram, cover: r.data.events.find((e) => e.cover)?.cover ?? null, events: r.data.events }),
      );
    else
      void getChampionship(slug).then((r) =>
        !r.ok ? setError(r.error) : setData(r.data && { name: [r.data.championship.name, r.data.championship.season].filter(Boolean).join(" "), subtitle: [r.data.championship.sport, r.data.championship.organizer && `Organização: ${r.data.championship.organizer}`].filter(Boolean).join(" · ") || null, description: r.data.championship.description, instagram: null, cover: r.data.championship.cover ?? r.data.events.find((e) => e.cover)?.cover ?? null, events: r.data.events }),
      );
  }, [kind, slug]);

  const path = `/${kind === "equipe" ? "equipes" : "campeonatos"}/${slug}`;
  useHead(
    data
      ? {
          title: data.name,
          description: `${data.events.length} jogo${data.events.length === 1 ? "" : "s"} ${kind === "equipe" ? "da equipe" : "do campeonato"} cobertos pela GK Mídias, com galerias de fotos.`,
          image: data.cover ? mediaUrl(data.cover.storage_path) : "/fotos/estadio-noite.jpg",
          path,
          jsonLd: { "@context": "https://schema.org", "@type": kind === "equipe" ? "SportsTeam" : "SportsEvent", name: data.name },
        }
      : data === null
        ? { title: kind === "equipe" ? "Equipe não encontrada" : "Campeonato não encontrado" }
        : null,
  );

  if (error) return <div className="wrap ev-page" style={{ paddingTop: 140 }}><p className="notice">Não foi possível carregar agora.</p></div>;
  if (data === undefined) return <div className="band" aria-busy="true" />;
  if (data === null)
    return (
      <div className="wrap ev-page" style={{ paddingTop: 140 }}>
        <h1 className="t-display">{kind === "equipe" ? "Equipe não encontrada" : "Campeonato não encontrado"}</h1>
        <p className="t-lead"><Link className="link" to="/eventos">Veja todos os eventos</Link>.</p>
      </div>
    );

  const past = data.events.filter((e) => !isUpcoming(e));
  const next = data.events.filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  return (
    <>
      <PageBand media={data.cover} kicker={<><Link to="/eventos">Eventos</Link> / {kind === "equipe" ? "Equipe" : "Campeonato"}</>} title={data.name}>
        {data.subtitle && <span>{data.subtitle}</span>}
        <span>{data.events.length} jogo{data.events.length === 1 ? "" : "s"} com a GK</span>
        {data.instagram && <a href={`https://instagram.com/${data.instagram.replace(/^@/, "")}`} target="_blank" rel="noopener noreferrer">Instagram</a>}
      </PageBand>
      <section className="wrap ev-page">
        {data.description && <p className="t-lead" style={{ marginBottom: 40 }}>{data.description}</p>}
        {next.length > 0 && (
          <>
            <h2 className="t-section" style={{ marginBottom: 24 }}>Próximos jogos</h2>
            <div className="ev-grid" style={{ marginBottom: 64 }}>{next.map((e) => <EventCard key={e.id} e={e} />)}</div>
          </>
        )}
        <h2 className="t-section" style={{ marginBottom: 24 }}>Galerias</h2>
        {past.length ? <div className="ev-grid">{past.map((e) => <EventCard key={e.id} e={e} />)}</div> : <p className="t-body">As galerias aparecem aqui depois dos jogos.</p>}
      </section>
    </>
  );
}
