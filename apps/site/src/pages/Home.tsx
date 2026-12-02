import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { formatBRL, waLink } from "@gk/core";
import { Portfolio, type PortfolioItem } from "../components/Portfolio";
import { MediaFrame } from "../components/MediaFrame";
import { Chalk } from "../components/Chalk";
import { useSettings } from "../components/Layout";
import { getCatalog, type CatalogItem, type MediaAsset } from "../lib/api";
import { useSiteMedia } from "../lib/media";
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
  { aspect: 1, slot: "Vídeo curto — lance em câmera lenta" },
  { aspect: 1.5, slot: "Horizontal — bastidor do jogo" },
  { aspect: 0.67, slot: "Vertical — beach tennis" },
  { aspect: 1, slot: "Quadrada — futsal" },
].map((s, i) => ({ id: `slot-${i}`, sport: null, event: null, athlete: null, caption: null, ...s }));

/** Serviços da bio do Instagram (@gk.midias) e do site atual. Preços só vêm do painel. */
const SERVICE_FALLBACK = [
  { slug: "fotografia", name: "Cobertura de jogos", description: "Fotografia da partida inteira, do aquecimento à comemoração." },
  { slug: "video", name: "Vídeo do jogo", description: "Captação em vídeo dos principais lances." },
  { slug: "melhores-momentos", name: "Melhores momentos", description: "Cortes curtos com os lances decisivos, prontos para as redes." },
  { slug: "artes", name: "Artes para atletas", description: "Peças com as fotos do jogo para o atleta postar e guardar." },
  { slug: "artes-clubes", name: "Artes para clubes", description: "Anúncios de reforço, boas-vindas e destaques do elenco." },
];

function priceLabel(i: CatalogItem) {
  const v = formatBRL(i.unit_cents);
  return i.model === "per_athlete" ? `${v} por atleta` : i.model === "per_hour" ? `${v} por hora` : v;
}

export function Home() {
  const settings = useSettings();
  const media = useSiteMedia();
  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  useEffect(() => {
    void getCatalog().then((r) => setCatalog(r.ok ? r.data.items.filter((i) => i.kind !== "addon") : []));
  }, []);
  useReveals([media, catalog]);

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

  const wa = settings?.whatsapp ? waLink(settings.whatsapp, "Olá, GK Mídias! Quero saber mais sobre a cobertura de um jogo.") : null;
  const highlights = media?.portfolio.filter((m) => m.featured) ?? [];

  return (
    <>
      {/* primeira tela: o fundador e os serviços (referência "What I can offer") */}
      <Services catalog={catalog} images={media?.services ?? {}} wa={wa} first />

      {/* índice de ações: as quatro portas do site GHC, em versão editorial */}
      <nav className="index" aria-label="Ações principais">
        <div className="wrap index-inner">
          <IndexLink to="/agendar" title="Agendar um jogo" text="Escolha a data e receba o orçamento na hora" />
          <IndexLink to="/autorizacao" title="Autorizar imagem" text="Termo digital para responsáveis, com protocolo" />
          {settings?.banlekUrl && <IndexLink href={settings.banlekUrl} title="Comprar fotos avulsas" text="Álbuns dos jogos na Banlek" />}
          {wa && <IndexLink href={wa} title="Falar no WhatsApp" text="Atendimento comercial e dúvidas" />}
        </div>
      </nav>

      <Portfolio items={portfolio} />

      <section className="section moments" aria-labelledby="mm-title">
        <div className="wrap moments-head">
          <div>
            <p className="kicker">Melhores momentos</p>
            <h2 id="mm-title" className="t-section">Os segundos que decidem o jogo.</h2>
          </div>
          <p className="t-body">Cortes verticais, feitos para o celular de quem estava em campo.</p>
        </div>
        <ul className="film" aria-label="Vídeos e fotos em destaque">
          {(highlights.length ? highlights : Array.from({ length: 6 }, () => null)).map((m, i) => (
            <li key={m?.id ?? i} className="film-item reveal-up" style={{ ["--d" as string]: `${i * 70}ms` }}>
              <div className="film-media">
                <MediaFrame media={m} slot={m ? undefined : "Vídeo vertical 9:16"} art={i % 2 ? "goal" : "arc"} videoAutoplay />
              </div>
              {m?.caption && <p className="t-caption">{m.caption}</p>}
            </li>
          ))}
        </ul>
      </section>

      <section className="section steps-sec" aria-labelledby="how-title">
        <Chalk variant="halfway" className="steps-chalk" />
        <div className="wrap steps-grid">
          <div className="steps-intro">
            <p className="kicker">Como funciona</p>
            <h2 id="how-title" className="t-section">Do agendamento à entrega, sem troca de mensagens infinita.</h2>
            <Link to="/agendar" className="btn btn-primary">Agendar jogo</Link>
          </div>
          <ol className="how">
            <li className="reveal-up"><span className="score">1</span><div><h3 className="t-sub">Conte sobre o jogo</h3><p className="t-body">Data, horário, categoria, local e formato da cobertura.</p></div></li>
            <li className="reveal-up" style={{ ["--d" as string]: "80ms" }}><span className="score">2</span><div><h3 className="t-sub">Veja o orçamento na hora</h3><p className="t-body">Serviços, adicionais e deslocamento calculados automaticamente.</p></div></li>
            <li className="reveal-up" style={{ ["--d" as string]: "160ms" }}><span className="score">3</span><div><h3 className="t-sub">Confirme com o sinal</h3><p className="t-body">A GK confirma a data e você paga 30% por Pix. O restante fica para depois.</p></div></li>
            <li className="reveal-up" style={{ ["--d" as string]: "240ms" }}><span className="score">4</span><div><h3 className="t-sub">Receba o material</h3><p className="t-body">No pacote, o álbum completo. No avulso, as fotos ficam à venda na Banlek.</p></div></li>
          </ol>
        </div>
      </section>

      <About images={media?.about ?? []} />

      <section className="closing" aria-labelledby="closing-title">
        <Chalk variant="center" className="closing-chalk" />
        <div className="wrap closing-inner">
          <h2 id="closing-title" className="t-hero reveal-up">Tem jogo marcado?</h2>
          <p className="t-lead reveal-up" style={{ ["--d" as string]: "100ms" }}>Escolha a data agora. A confirmação chega pelo WhatsApp.</p>
          <div className="closing-ctas reveal-up" style={{ ["--d" as string]: "180ms" }}>
            <Link to="/agendar" className="btn btn-primary">Agendar jogo</Link>
            {wa && <a href={wa} className="btn btn-ghost" target="_blank" rel="noopener noreferrer">Falar no WhatsApp</a>}
          </div>
        </div>
      </section>
    </>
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

/** Serviços: retrato do fundador à esquerda, grade numerada à direita (referência "What I can offer"). */
function Services({ catalog, images, wa, first }: { catalog: CatalogItem[] | null; images: Record<string, MediaAsset>; wa: string | null; first?: boolean }) {
  const Title = first ? "h1" : "h2";
  const portraitRef = useRef<HTMLDivElement>(null);
  useParallax(portraitRef, 30);
  const rows = catalog && catalog.length
    ? catalog.map((c) => ({ slug: c.slug, name: c.name, description: c.description ?? "", price: priceLabel(c), iphone: c.iphone_option }))
    : SERVICE_FALLBACK.map((s) => ({ ...s, price: null as string | null, iphone: false }));

  // como na referência: primeira coluna começa no topo, a segunda começa uma célula abaixo
  const total = rows.length + (wa ? 1 : 0);
  const half = Math.ceil(total / 2);
  const place = (i: number) => (i < half ? { gridColumn: 1, gridRow: i + 1 } : { gridColumn: 2, gridRow: i - half + 2 });

  return (
    <section id="servicos" className={`offer ${first ? "is-first" : ""}`} aria-labelledby="svc-title">
      <div className="offer-left">
        <div className="offer-portrait" aria-hidden={!images._retrato}>
          <div ref={portraitRef} className="offer-portrait-par">
            <MediaFrame media={images._retrato} slot="Retrato P&B do fundador sobre fundo preto" art="corner" />
          </div>
        </div>
        <div className="offer-copy">
          <Title id="svc-title" className="t-display">O que a GK entrega</Title>
          <p className="t-lead">Cobertura, vídeo e design esportivo para atletas, famílias, clubes e campeonatos. O orçamento sai na hora, com o deslocamento incluído.</p>
          <div className="offer-actions">
            {first && <Link to="/agendar" className="btn btn-primary">Agendar jogo</Link>}
            <a href="#portfolio" className="offer-link">
              Ver o portfólio
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8" /></svg>
            </a>
          </div>
        </div>
      </div>
      <ol className="offer-grid">
        {rows.map((r, i) => (
          <li key={r.slug} className={`offer-cell reveal-up ${i === 0 || i === half ? "is-top" : ""}`} style={{ ["--d" as string]: `${i * 70}ms`, ...place(i) }}>
            <Link to="/agendar" className="offer-card">
              <span className="offer-thumb"><MediaFrame media={images[r.slug]} slot={images[r.slug] ? undefined : "Foto"} art="box" /></span>
              <span className="offer-num score" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="offer-name">{r.name}</h3>
              <p className="t-body">{r.description}{r.iphone && " Também com captação em iPhone."}</p>
              <span className="offer-price t-caption">{r.price ? `A partir de ${r.price}` : "Valor calculado no agendamento"}</span>
            </Link>
          </li>
        ))}
        {wa && (
          <li className={`offer-cell offer-cta reveal-up ${rows.length === half ? "is-top" : ""}`} style={{ ["--d" as string]: `${rows.length * 70}ms`, ...place(rows.length) }}>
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

function About({ images }: { images: MediaAsset[] }) {
  const backRef = useRef<HTMLDivElement>(null);
  useParallax(backRef, 36);
  return (
    <section id="sobre" className="section about" aria-labelledby="sobre-title">
      <div className="wrap about-grid">
        <div className="about-photos">
          <div className="about-back reveal-mask cut">
            <div ref={backRef} className="about-par">
              <MediaFrame media={images[0]} slot="Kaique, fundador da GK" art="corner" />
            </div>
          </div>
          <div className="about-front reveal-mask">
            <MediaFrame media={images[1]} slot="Bastidores da GK" art="arc" />
          </div>
          <img className="about-mascot" src="/mascote-gk.png" alt="Mascote da GK Mídias" width="316" height="372" loading="lazy" />
        </div>
        <div className="about-copy">
          <p className="kicker">Sobre a GK</p>
          <h2 id="sobre-title" className="t-display reveal-up">{content.about.title}</h2>
          {content.about.body.map((p, i) => (
            <p key={p} className="t-lead reveal-up" style={{ ["--d" as string]: `${(i + 1) * 90}ms` }}>{p}</p>
          ))}
          <dl className="about-facts reveal-up" style={{ ["--d" as string]: "260ms" }}>
            <div><dt className="t-caption">Jogos cobertos</dt><dd className="about-big score">{content.about.gamesCovered}</dd></div>
            <div><dt className="t-caption">Modalidades</dt><dd>Futebol, futsal e beach tennis</dd></div>
            <div className="about-wide"><dt className="t-caption">Coberturas em destaque</dt><dd>{content.about.highlights.join(", ")}</dd></div>
          </dl>
        </div>
      </div>
    </section>
  );
}
