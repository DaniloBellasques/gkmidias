import { useEffect, useState } from "react";
import { getHeroSlides, getPortfolio, getSiteImages, type MediaAsset } from "./api";
// lista de fotos da pasta /fotos, embutida no código: a abertura não espera nenhuma requisição
import LOCAL_MANIFEST from "./fotos.json";

/** Formato da lista local em src/lib/fotos.json */
interface LocalItem {
  src: string;
  kind?: "photo" | "video";
  poster?: string;
  width?: number;
  height?: number;
  alt?: string;
  caption?: string;
  sport?: string;
  event?: string;
  athlete?: string;
  featured?: boolean;
}
interface LocalManifest {
  hero?: { src: string; headline: string; caption?: string; focal?: [number, number] }[];
  portfolio?: LocalItem[];
  sobre?: string[];
  servicos?: Record<string, string>;
  fechamento?: string;
}

export interface HeroItem {
  id: string;
  headline: string;
  caption: string | null;
  focal: [number, number];
  media: MediaAsset | null;
}

export interface SiteMedia {
  hero: HeroItem[];
  portfolio: MediaAsset[];
  about: MediaAsset[];
  services: Record<string, MediaAsset>;
  closing: MediaAsset | null;
  source: "banco" | "pasta" | "nenhuma";
}

const asset = (id: string, i: LocalItem): MediaAsset => ({
  id,
  kind: i.kind ?? (/\.(mp4|webm|mov)$/i.test(i.src) ? "video" : "photo"),
  storage_path: i.src,
  poster_path: i.poster ?? null,
  width: i.width ?? null,
  height: i.height ?? null,
  alt: i.alt ?? i.caption ?? "Foto da GK Mídias",
  caption: i.caption ?? null,
  sport: i.sport ?? null,
  event_label: i.event ?? null,
  event_date: null,
  athlete_id: null,
  athlete_label: i.athlete ?? null,
  featured: !!i.featured,
});

const loadLocal = (): LocalManifest => LOCAL_MANIFEST as unknown as LocalManifest;

type DbSlide = { id: string; headline: string; subline: string | null; focal_x: number; focal_y: number; media: MediaAsset | null };

/** Junta banco e pasta: cada parte usa o banco quando a equipe já cadastrou algo nela. */
function compose(dbHero: DbSlide[], dbPort: MediaAsset[], fixed: Record<string, MediaAsset> = {}): SiteMedia {
  const local = loadLocal();
  const localHero = (local.hero ?? []).map((h, i) => ({
    id: `lh${i}`,
    headline: h.headline,
    caption: h.caption ?? null,
    focal: h.focal ?? [0.5, 0.5],
    media: { ...asset(`lh${i}`, { src: h.src, alt: h.caption }), focal_x: (h.focal ?? [0.5, 0.5])[0], focal_y: (h.focal ?? [0.5, 0.5])[1] },
  })) as HeroItem[];
  const hero: HeroItem[] = dbHero.length
    ? dbHero.map((s) => ({ id: s.id, headline: s.headline, caption: s.subline, focal: [s.focal_x, s.focal_y], media: s.media ? { ...s.media, focal_x: s.focal_x, focal_y: s.focal_y } : null }))
    : localHero;
  const portfolio = dbPort.length ? dbPort : (local.portfolio ?? []).map((p, i) => asset(`lp${i}`, p));
  const about = (local.sobre ?? []).map((src, i) => asset(`la${i}`, { src }));
  const services = Object.fromEntries(Object.entries(local.servicos ?? {}).map(([k, src]) => [k, asset(`ls-${k}`, { src })]));
  if (fixed.servicos_retrato) services._retrato = fixed.servicos_retrato;
  const closing = fixed.fechamento ?? (local.fechamento ? asset("lc", { src: local.fechamento, alt: "Kaique, fundador da GK Mídias" }) : null);
  return { hero, portfolio, about, services, closing, source: dbHero.length || dbPort.length ? "banco" : hero.length || portfolio.length ? "pasta" : "nenhuma" };
}

/** A pasta /fotos aparece já no primeiro desenho da página; o que estiver no banco substitui em seguida. */
export function useSiteMedia(): SiteMedia | null {
  const [m, setM] = useState<SiteMedia | null>(() => compose([], []));
  useEffect(() => {
    void (async () => {
      const [slides, port, fixed] = await Promise.all([getHeroSlides(), getPortfolio(), getSiteImages()]);
      const dbHero = slides.ok ? (slides.data as DbSlide[]).filter((x) => x.media) : [];
      const dbPort = port.ok ? port.data : [];
      const dbFixed = fixed.ok ? fixed.data : {};
      if (dbHero.length || dbPort.length || Object.keys(dbFixed).length) setM(compose(dbHero, dbPort, dbFixed));
    })();
  }, []);
  return m;
}
