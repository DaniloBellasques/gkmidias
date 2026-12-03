import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { formatBRL, waLink } from "@gk/core";
import { Portfolio, type PortfolioItem } from "../components/Portfolio";
import { MediaFrame } from "../components/MediaFrame";
import { useSettings } from "../components/Layout";
import { getCatalog, getSiteTexts, getTeam, type CatalogItem, type MediaAsset, type TeamMember } from "../lib/api";
import { isUpcoming, listEvents, type PublicEvent } from "../lib/events";
import { EventCard } from "../components/EventCard";
import { useSiteMedia, type HeroItem } from "../lib/media";
import { useParallax, useReveals } from "../lib/reveal";
import { content } from "../content";
import "./Home.css";

// molduras do portfólio enquanto não há fotos: dizem qual foto oficial entra em cada espaço
const PORTFOLIO_SLOTS: PortfolioItem[] = [
  { aspect: 1.5, slot: "Foto de destaque — o lance mais forte da temporada" },
  { aspect: 0.67, slot: "Vertical — goleiro em defesa" },
  { aspect: 1, slot: "Quadrada — comemoração" },
  { aspect: 1.5, slot: "Horizontal — disputa de bola" },
  { aspect: 1.5, slot: "Horizontal grande — torcida ou equipe" },
  { aspect: 0.8, slot: "Vertical — retrato de atleta" },
].map((s, i) => ({ id: `slot-${i}`, sport: null, event: null, athlete: null, caption: null, ...s }));

/** Serviços da bio do Instagram (@gk.midias). Preços só vêm do catálogo do banco. */
const SERVICE_FALLBACK = [
  { slug: "video-do-jogo", name: "Vídeo do jogo", description: "Partida gravada em vídeo, no iPhone ou com câmera profissional." },
  { slug: "fotografia-esportiva", name: "Fotografia esportiva", description: "Fotos de ação tratadas, de campo, quadra e areia." },
  { slug: "melhores-momentos", name: "Melhores momentos", description: "Os lances decisivos em vídeo curto, prontos para as redes." },
  { slug: "carrossel-do-atleta", name: "Artes para atletas", description: "Carrosséis e flyers com as fotos do jogo." },
];

const STEPS = [
  ["Escolha o serviço", "Vídeo do jogo, fotos, melhores momentos ou artes."],
  ["Personalize a cobertura", "Quantidade de partidas, câmera ou iPhone e adicionais."],
  ["Informe o local", "Pelo CEP. O deslocamento entra no cálculo automaticamente."],
  ["Receba o orçamento", "O valor aparece na hora, antes de qualquer pagamento."],
  ["Contrate", "A GK confirma a data e você paga o sinal de 30% por Pix."],
  ["Acompanhe o pedido", "Pagamento, produção e entrega numa página só sua."],
] as const;

function priceLabel(i: CatalogItem) {
  const v = formatBRL(i.unit_cents);
  return i.model === "per_athlete" ? `${v} por atleta` : i.model === "per_hour" ? `${v} por hora` : v;
}

export function Home() {
  const settings = useSettings();
  const media = useSiteMedia();
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const [events, setEvents] = useState<PublicEvent[] | null>(null);
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>(content.texts);
  useEffect(() => {
    void getCatalog().then((r) => setCatalog(r.ok ? r.data.items.filter((i) => i.kind !== "addon") : []));
    // falha ao ler eventos não quebra a página inicial: os blocos simplesmente não aparecem
    void listEvents().then((r) => setEvents(r.ok ? r.data : []));
    void getTeam().then((r) => setTeam(r.ok && r.data.length ? r.data : null));
    void getSiteTexts().then((r) => r.ok && setTexts((t) => ({ ...t, ...r.data })));
  }, []);
  useReveals([media, catalog, events, team]);

  const portfolio: PortfolioItem[] = useMemo(() => {
    if (!media) return [];
    if (!media.portfolio.length) return PORTFOLIO_SLOTS;
    return media.portfolio.map((m) => ({
      id: m.id,
      media: m,
      aspect: m.width && m.height ? m.width / m.height : 1.5,
      sport: m.sport,
      event: m.event_label,
      athlete: m.athlete_label,
      caption: m.caption,
    }));
  }, [media]);

  const wa = settings?.whatsapp ? waLink(settings.whatsapp, "Olá, GK Mídias! Quero um orçamento para cobrir um jogo.") : null;

  return (
    <>
      <Hero slides={media?.hero ?? null} title={texts.hero_title} subtitle={texts.hero_subtitle} />

      {/* atalhos para quem já sabe o que quer */}
      <nav className="index" aria-label="Ações principais">
        <div className="wrap index-inner">
          <IndexLink to="/agendar" title="Solicitar orçamento" text="Escolha o serviço e veja o valor na hora" />
          <IndexLink to="/eventos" title="Encontrar meu jogo" text="Agenda e galerias dos jogos cobertos" />
          <IndexLink to="/autorizacao" title="Autorizar imagem" text="Termo digital para responsáveis, com protocolo" />
          {settings?.banlekUrl ? (
            <IndexLink href={settings.banlekUrl} title="Comprar fotos avulsas" text="Álbuns dos jogos na Banlek" />
          ) : wa ? (
            <IndexLink href={wa} title="Falar no WhatsApp" text="Atendimento comercial e dúvidas" />
          ) : null}
        </div>
      </nav>

      <Portfolio items={portfolio} title={texts.portfolio_title} />

      {/* agenda e galerias reais, vindas dos eventos publicados no GK Studio */}
      {events && <HomeEvents events={events} />}

      <Services catalog={catalog} images={media?.services ?? {}} wa={wa} title={texts.services_title} intro={texts.services_intro} />

      <section className="section how-sec" aria-labelledby="how-title">
        <div className="wrap">
          <header className="how-head">
            <h2 id="how-title" className="t-section">{texts.how_title}</h2>
            <p className="t-lead">{texts.how_intro}</p>
          </header>
          <ol className="how6">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="reveal-up" style={{ ["--d" as string]: `${i * 60}ms` }}>
                <span className="how6-n score" aria-hidden="true">{i + 1}</span>
                <h3 className="t-sub">{t}</h3>
                <p className="t-body">{d}</p>
              </li>
            ))}
          </ol>
          <Link to="/agendar" className="btn btn-primary how-cta">Solicitar orçamento</Link>
        </div>
      </section>

      <Team members={team} title={texts.team_title} quote={texts.team_intro} author={texts.team_quote_author} />

      <Closing photo={media?.closing ?? null} title={texts.closing_title} subtitle={texts.closing_subtitle} wa={wa} />
    </>
  );
}

/** Abertura: a foto é a protagonista; o texto ocupa a coluna da esquerda, sem cobrir rostos. */
function Hero({ slides, title, subtitle }: { slides: HeroItem[] | null; title: string; subtitle: string }) {
  const real = (slides ?? []).filter((s) => s.media);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  // as fotos seguintes só baixam depois que a página terminou de carregar (não disputam banda com a primeira)
  const [rest, setRest] = useState(false);
  useEffect(() => {
    if (rest) return;
    let t: ReturnType<typeof setTimeout>;
    const go = () => { t = setTimeout(() => setRest(true), 1200); };
    if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
    return () => { removeEventListener("load", go); clearTimeout(t); };
  }, [rest]);
  useEffect(() => { if (i > 0) setRest(true); }, [i]);
  useEffect(() => {
    if (!rest || real.length < 2 || paused || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => !document.hidden && setI((x) => (x + 1) % real.length), 6500);
    return () => clearInterval(t);
  }, [rest, real.length, paused]);

  return (
    <section className="hero2" aria-labelledby="hero-title">
      <div className="hero2-glow" aria-hidden="true" />
      <div className="hero2-media" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        {real.length ? (
          real.map((s, k) => (
            <figure key={s.id} className={`hero2-slide ${k === i ? "is-on" : ""}`} aria-hidden={k !== i}>
              {(k === 0 || rest) && <MediaFrame media={s.media} eager={k === 0} sizes="(max-width: 900px) 100vw, 46vw" />}
              {s.caption && <figcaption className="t-caption">{s.caption}</figcaption>}
            </figure>
          ))
        ) : (
          <figure className="hero2-slide is-on">
            <MediaFrame media={null} slot="Foto principal do site: um lance em alta resolução" art="box" />
          </figure>
        )}
      </div>
      <div className="wrap hero2-inner">
        <div className="hero2-copy">
          <h1 id="hero-title" className="hero2-title">{title}</h1>
          <p className="hero2-sub">{subtitle}</p>
          <div className="hero2-ctas">
            <Link to="/agendar" className="btn btn-primary">Solicitar orçamento</Link>
            <a href="#portfolio" className="btn btn-ghost">Explorar portfólio</a>
          </div>
          {real.length > 1 && (
            <div className="hero2-dots" role="group" aria-label="Escolher foto">
              {real.map((s, k) => (
                <button
                  key={s.id}
                  type="button"
                  className={k === i ? "is-on" : ""}
                  aria-pressed={k === i}
                  aria-label={`Foto ${k + 1} de ${real.length}${s.caption ? `: ${s.caption}` : ""}`}
                  onClick={() => { setI(k); setPaused(true); }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function IndexLink({ to, href, title, text }: { to?: string; href?: string; title: string; text: string }) {
  const inner = (
    <>
      <strong className="t-sub">{title}</strong>
      <span className="t-body">{text}</span>
      <svg className="index-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg>
    </>
  );
  return to ? (
    <Link to={to} className="index-link">{inner}</Link>
  ) : (
    <a href={href} className="index-link" target="_blank" rel="noopener noreferrer">{inner}</a>
  );
}

/** Serviços: retrato do fundador à esquerda, grade numerada à direita (pedido do cliente em 01/12/2026). */
function Services({ catalog, images, wa, title, intro }: { catalog: CatalogItem[] | null; images: Record<string, MediaAsset>; wa: string | null; title: string; intro: string }) {
  const portraitRef = useRef<HTMLDivElement>(null);
  useParallax(portraitRef, 30);
  const rows = catalog && catalog.length
    ? catalog.map((c) => ({ slug: c.slug, name: c.name, description: c.description ?? "", price: c.unit_cents > 0 ? `A partir de ${priceLabel(c)}` : "Sob orçamento", iphone: c.iphone_option, image: c.image ?? images[c.slug] ?? null }))
    : SERVICE_FALLBACK.map((s) => ({ ...s, price: null as string | null, iphone: false, image: images[s.slug] ?? null }));

  // primeira coluna começa no topo, a segunda começa uma célula abaixo
  const total = rows.length + (wa ? 1 : 0);
  const half = Math.ceil(total / 2);
  const place = (i: number) => (i < half ? { gridColumn: 1, gridRow: i + 1 } : { gridColumn: 2, gridRow: i - half + 2 });

  return (
    <section id="servicos" className="offer" aria-labelledby="svc-title">
      <div className="offer-left">
        <div className="offer-portrait" aria-hidden={!images._retrato}>
          <div ref={portraitRef} className="offer-portrait-par">
            <MediaFrame media={images._retrato} slot="Retrato P&B do fundador sobre fundo preto" art="corner" sizes="(max-width: 900px) 100vw, 40vw" />
          </div>
        </div>
        <div className="offer-copy">
          <h2 id="svc-title" className="t-display">{title}</h2>
          <p className="t-lead">{intro}</p>
          <div className="offer-actions">
            <Link to="/agendar" className="btn btn-primary">Solicitar orçamento</Link>
          </div>
        </div>
      </div>
      <ol className="offer-grid">
        {rows.map((r, i) => (
          <li key={r.slug} className={`offer-cell reveal-up ${i === 0 || i === half ? "is-top" : ""}`} style={{ ["--d" as string]: `${i * 60}ms`, ...place(i) }}>
            <Link to="/agendar" className="offer-card">
              {r.image && <span className="offer-thumb"><MediaFrame media={r.image} sizes="96px" /></span>}
              <span className="offer-num score" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="offer-name">{r.name}</h3>
              <p className="t-body">{r.description}{r.iphone && " Também com captação em iPhone."}</p>
              <span className="offer-price t-caption">{r.price ?? "Valor calculado no agendamento"}</span>
            </Link>
          </li>
        ))}
        {wa && (
          <li className={`offer-cell offer-cta reveal-up ${rows.length === half ? "is-top" : ""}`} style={{ ["--d" as string]: `${rows.length * 60}ms`, ...place(rows.length) }}>
            <a href={wa} className="offer-card" target="_blank" rel="noopener noreferrer">
              <h3 className="offer-name">Precisa de algo diferente?</h3>
              <p className="t-body">Fale com a GK pelo WhatsApp e monte a cobertura do seu jeito.</p>
            </a>
          </li>
        )}
      </ol>
    </section>
  );
}

/**
 * "Quem faz a GK": layout aprovado — quatro fotos lado a lado (duas do Kaique, duas da Ana Clara), cada uma com
 * nome e legenda; depois os textos da equipe e a frase com barra dourada e assinatura em dourado.
 * Fotos, legendas, textos e a frase são trocados pelo GK Studio sem mudar a estrutura.
 */
function Team({ members, title, quote, author }: { members: TeamMember[] | null; title: string; quote: string; author: string }) {
  const local = (src: string, alt: string, id: string) =>
    ({ id, kind: "photo", storage_path: src, poster_path: null, width: null, height: null, alt, caption: null, sport: null, event_label: null, event_date: null, athlete_id: null, athlete_label: null, featured: false, focal_y: 0.28 }) as MediaAsset;
  const list: TeamMember[] = members ?? content.team.map((m) => ({
    id: m.id, name: m.name, role_label: m.role_label, bio: m.bio, instagram: m.instagram,
    photo: local(m.photo, m.alt, `${m.id}-1`), photo_caption: null,
    photo2: m.photo2 ? local(m.photo2, m.alt2 ?? m.alt, `${m.id}-2`) : null, photo2_caption: m.caption2 ?? null,
  }));
  const photos = list.flatMap((m) => [
    { key: `${m.id}-1`, name: m.name, caption: m.photo_caption || m.role_label, media: m.photo },
    ...(m.photo2 ? [{ key: `${m.id}-2`, name: m.name, caption: m.photo2_caption || m.role_label, media: m.photo2 }] : []),
  ]);
  return (
    <section id="sobre" className="section team" aria-labelledby="team-title">
      <div className="wrap">
        <header className="team-head">
          <h2 id="team-title" className="t-display reveal-up">{title}</h2>
        </header>
        <ul className="team-grid">
          {photos.map((p, i) => (
            <li key={p.key} className="team-card reveal-up" style={{ ["--d" as string]: `${80 + i * 70}ms` }}>
              <div className="team-photo">
                <MediaFrame media={p.media ?? null} slot={`Foto de ${p.name}`} art="corner" sizes="(max-width: 600px) 100vw, (max-width: 1000px) 50vw, 25vw" focalY={p.media?.focal_y ?? 0.28} />
              </div>
              <h3 className="team-name">{p.name}</h3>
              {p.caption && <p className="team-role">{p.caption}</p>}
            </li>
          ))}
        </ul>
        <div className="team-text">
          <div className="team-bios">
            {list.filter((m) => m.bio).map((m) => (
              <p key={m.id} className="t-body reveal-up">
                <strong className="team-bio-name">{m.name}.</strong> {m.bio}
                {m.instagram && <> <a className="team-ig" href={`https://instagram.com/${m.instagram}`} target="_blank" rel="noopener noreferrer">@{m.instagram}</a></>}
              </p>
            ))}
          </div>
          {quote && (
            <figure className="team-quote reveal-up">
              <blockquote>“{quote}”</blockquote>
              {author && <figcaption>{author}</figcaption>}
            </figure>
          )}
        </div>
        <dl className="team-facts reveal-up">
          <div><dt className="t-caption">Jogos cobertos</dt><dd className="team-big score">{content.about.gamesCovered}</dd></div>
          <div><dt className="t-caption">Modalidades</dt><dd>Futebol, futsal e beach tennis</dd></div>
          <div className="team-wide"><dt className="t-caption">Coberturas em destaque</dt><dd>{content.about.highlights.join(", ")}</dd></div>
        </dl>
      </div>
    </section>
  );
}

function Closing({ photo, title, subtitle, wa }: { photo: MediaAsset | null; title: string; subtitle: string; wa: string | null }) {
  return (
    <section className="closing2" aria-labelledby="closing-title">
      {photo && (
        <div className="closing2-bg" aria-hidden="true">
          <MediaFrame media={{ ...photo, alt: "" }} sizes="100vw" focalY={0.3} />
        </div>
      )}
      <div className="wrap closing2-inner">
        <h2 id="closing-title" className="t-display reveal-up">{title}</h2>
        <p className="t-lead reveal-up" style={{ ["--d" as string]: "90ms" }}>{subtitle}</p>
        <div className="closing2-ctas reveal-up" style={{ ["--d" as string]: "160ms" }}>
          <Link to="/agendar" className="btn btn-primary">Solicitar orçamento</Link>
          {wa && <a href={wa} className="btn btn-ghost" target="_blank" rel="noopener noreferrer">Falar no WhatsApp</a>}
        </div>
      </div>
    </section>
  );
}

function HomeEvents({ events }: { events: PublicEvent[] }) {
  const upcoming = events.filter(isUpcoming).sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 3);
  const galleries = events.filter((e) => !isUpcoming(e)).slice(0, 3);
  if (!upcoming.length && !galleries.length) return null;
  return (
    <section className="section home-ev" aria-label="Agenda e galerias">
      <div className="wrap">
        {upcoming.length > 0 && (
          <div className="home-ev-block">
            <header className="home-ev-head">
              <h2 className="t-section reveal">Próximos jogos</h2>
              <Link to="/eventos?aba=proximos" className="home-ev-all">Ver agenda</Link>
            </header>
            <div className="home-ev-grid">{upcoming.map((e) => <EventCard key={e.id} e={e} />)}</div>
          </div>
        )}
        {galleries.length > 0 && (
          <div className="home-ev-block">
            <header className="home-ev-head">
              <h2 className="t-section reveal">Últimas galerias</h2>
              <Link to="/eventos" className="home-ev-all">Ver todas</Link>
            </header>
            <div className="home-ev-grid">{galleries.map((e) => <EventCard key={e.id} e={e} />)}</div>
          </div>
        )}
      </div>
    </section>
  );
}
