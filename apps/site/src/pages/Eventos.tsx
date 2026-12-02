import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { PageBand } from "../components/PageBand";
import { EventCard } from "../components/EventCard";
import { isUpcoming, listEvents, matchup, type PublicEvent } from "../lib/events";
import { useHead } from "../lib/head";
import "./Eventos.css";

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function Eventos() {
  const [events, setEvents] = useState<PublicEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sport, setSport] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<"galerias" | "proximos">(params.get("aba") === "proximos" ? "proximos" : "galerias");

  useHead({
    title: "Agenda e galerias",
    description: "Jogos cobertos pela GK Mídias: encontre a galeria do seu jogo, compre suas fotos e veja os próximos eventos.",
    path: "/eventos",
  });

  const load = () => {
    setError(null);
    void listEvents().then((r) => (r.ok ? setEvents(r.data) : setError(r.error)));
  };
  useEffect(load, []);

  const sports = useMemo(() => [...new Set((events ?? []).map((e) => e.sport).filter(Boolean) as string[])].sort(), [events]);

  const filtered = useMemo(() => {
    const t = norm(q.trim());
    return (events ?? []).filter((e) => {
      if (sport && e.sport !== sport) return false;
      if (!t) return true;
      const hay = norm([e.title, matchup(e), e.championship?.name, e.city, e.venue_name, e.category].filter(Boolean).join(" "));
      return hay.includes(t);
    });
  }, [events, q, sport]);

  const upcoming = filtered.filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = filtered.filter((e) => !isUpcoming(e));
  // se não houver galerias e houver jogos futuros, abre direto nos próximos
  useEffect(() => {
    if (events && !events.some((e) => !isUpcoming(e)) && events.some(isUpcoming)) setTab("proximos");
  }, [events]);
  const list = tab === "galerias" ? past : upcoming;

  return (
    <>
      <PageBand kicker="Eventos" title="Encontre o seu jogo.">
        <p>Galerias dos jogos cobertos pela GK e a agenda das próximas coberturas.</p>
      </PageBand>

      <section className="wrap ev-page">
        <div className="ev-tools">
          <label className="ev-search">
            <span className="sr-only">Buscar por time, campeonato ou cidade</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" /></svg>
            <input className="input" type="search" placeholder="Buscar por time, campeonato ou cidade" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <div className="ev-tabs" role="tablist" aria-label="Tipo de evento">
            <button role="tab" aria-selected={tab === "galerias"} className={`chip ${tab === "galerias" ? "is-on" : ""}`} onClick={() => setTab("galerias")}>
              Galerias <span className="ev-count">{past.length}</span>
            </button>
            <button role="tab" aria-selected={tab === "proximos"} className={`chip ${tab === "proximos" ? "is-on" : ""}`} onClick={() => setTab("proximos")}>
              Próximos jogos <span className="ev-count">{upcoming.length}</span>
            </button>
          </div>
          {sports.length > 1 && (
            <div className="chips" role="radiogroup" aria-label="Modalidade">
              {[null, ...sports].map((s) => (
                <button key={s ?? "todas"} role="radio" aria-checked={sport === s} className={`chip chip-sm ${sport === s ? "is-on" : ""}`} onClick={() => setSport(s)}>
                  {s ?? "Todas as modalidades"}
                </button>
              ))}
            </div>
          )}
        </div>

        {error ? (
          <p className="notice">
            Não foi possível carregar os eventos agora. <button className="linkish" onClick={load}>Tentar de novo</button>
          </p>
        ) : events === null ? (
          <div className="ev-grid" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="ev-skeleton" />)}</div>
        ) : list.length === 0 ? (
          <div className="ev-empty">
            <p className="t-lead">
              {events.length === 0
                ? "A agenda da GK está sendo montada. Os jogos cobertos e as galerias aparecem aqui assim que forem publicados."
                : q || sport
                  ? "Nenhum evento com essa busca."
                  : tab === "galerias"
                    ? "Nenhuma galeria publicada ainda."
                    : "Nenhum jogo agendado no momento."}
            </p>
            <p className="t-body">
              Vai ter jogo e quer cobertura? <Link className="link" to="/agendar">Agende com a GK</Link>.
            </p>
          </div>
        ) : (
          <div className="ev-grid">
            {list.map((e, i) => (
              <div key={e.id} className={i === 0 && list.length > 2 ? "ev-feature" : ""}>
                <EventCard e={e} size={i === 0 && list.length > 2 ? "lg" : "md"} />
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
