import { useEffect, useState } from "react";
import { getHeroSlides, getPortfolio, type MediaAsset } from "./api";

/** Formato da lista local em /public/fotos/fotos.json */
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

async function loadLocal(): Promise<LocalManifest | null> {
  try {
    const r = await fetch("/fotos/fotos.json", { cache: "no-cache" });
    return r.ok ? ((await r.json()) as LocalManifest) : null;
  } catch {
    return null;
  }
}

/** Banco primeiro; se vazio, a pasta /fotos; se nada, molduras rotuladas. */
export function useSiteMedia(): SiteMedia | null {
  const [m, setM] = useState<SiteMedia | null>(null);
  useEffect(() => {
    void (async () => {
      const [slides, port, local] = await Promise.all([getHeroSlides(), getPortfolio(), loadLocal()]);
      const dbHero = slides.ok ? slides.data : [];
      const dbPort = port.ok ? port.data : [];
      if (dbHero.length || dbPort.length) {
        setM({
          hero: dbHero.map((s) => ({ id: s.id, headline: s.headline, caption: s.subline, focal: [s.focal_x, s.focal_y], media: s.media })),
          portfolio: dbPort,
          about: [],
          services: {},
          source: "banco",
        });
        return;
      }
      const hero = (local?.hero ?? []).map((h, i) => ({
        id: `lh${i}`,
        headline: h.headline,
        caption: h.caption ?? null,
        focal: h.focal ?? [0.5, 0.5],
        media: asset(`lh${i}`, { src: h.src, alt: h.caption }),
      }));
      const portfolio = (local?.portfolio ?? []).map((p, i) => asset(`lp${i}`, p));
      const about = (local?.sobre ?? []).map((src, i) => asset(`la${i}`, { src }));
      const services = Object.fromEntries(Object.entries(local?.servicos ?? {}).map(([k, src]) => [k, asset(`ls-${k}`, { src })]));
      setM({ hero, portfolio, about, services, source: hero.length || portfolio.length ? "pasta" : "nenhuma" });
    })();
  }, []);
  return m;
}
