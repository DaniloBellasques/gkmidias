import { db, type MediaAsset } from "./api";

export interface TeamRef {
  slug: string;
  name: string;
}
export interface PublicEvent {
  id: string;
  slug: string;
  title: string;
  sport: string | null;
  category: string | null;
  starts_at: string;
  venue_name: string | null;
  city: string | null;
  description: string | null;
  banlek_album_url: string | null;
  championship: (TeamRef & { season?: string | null }) | null;
  home: TeamRef | null;
  away: TeamRef | null;
  cover: MediaAsset | null;
  /** só nos exemplos de pré-visualização (desenvolvimento) */
  sample?: boolean;
}
export interface Team {
  id: string;
  slug: string;
  name: string;
  city: string | null;
  sport: string | null;
  description: string | null;
  instagram: string | null;
  crest_path: string | null;
}
export interface Championship {
  id: string;
  slug: string;
  name: string;
  season: string | null;
  sport: string | null;
  organizer: string | null;
  description: string | null;
  cover: MediaAsset | null;
}

// colunas explícitas: o visitante não tem acesso ao pedido interno (order_id)
const EVENT_COLS = `id, slug, title, sport, category, starts_at, venue_name, city, description, banlek_album_url,
  championship:championships(slug, name, season),
  home:teams!public_events_home_team_id_fkey(slug, name),
  away:teams!public_events_away_team_id_fkey(slug, name),
  cover:media_assets(*)`;

/** Exemplos para ver o layout em desenvolvimento. Marcados na tela como "Exemplo"; nunca entram no build de produção. */
const previewOn = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_FRAMES === "true";
const img = (src: string, w: number, h: number, alt: string): MediaAsset => ({
  id: src, kind: "photo", storage_path: src, poster_path: null, width: w, height: h, alt, caption: null, sport: null,
  event_label: null, event_date: null, athlete_id: null, athlete_label: null, featured: false,
});
const day = (offset: number, hour = 9) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const SAMPLE: PublicEvent[] = previewOn
  ? [
      { id: "s1", slug: "exemplo-final-futsal-sub11", title: "Final do futsal Sub-11", sport: "Futsal", category: "Sub-11", starts_at: day(-3), venue_name: "Ginásio (exemplo)", city: "São Bernardo do Campo", description: null, banlek_album_url: "https://banlek.com", championship: { slug: "exemplo-copa", name: "Copa de exemplo", season: "2026" }, home: { slug: "exemplo-time-a", name: "Time A" }, away: { slug: "exemplo-time-b", name: "Time B" }, cover: img("/fotos/ig-foto-futsal-quadra.jpg", 480, 640, "Futsal"), sample: true },
      { id: "s2", slug: "exemplo-rodada-3", title: "Rodada 3 da liga", sport: "Futsal", category: "Adulto", starts_at: day(-10, 15), venue_name: "Quadra (exemplo)", city: "Santo André", description: null, banlek_album_url: null, championship: { slug: "exemplo-copa", name: "Copa de exemplo", season: "2026" }, home: { slug: "exemplo-time-b", name: "Time B" }, away: null, cover: img("/fotos/ig-foto-equipe-banco.jpg", 480, 640, "Equipe"), sample: true },
      { id: "s3", slug: "exemplo-amistoso", title: "Amistoso de futebol", sport: "Futebol", category: "Sub-15", starts_at: day(6, 10), venue_name: "Campo (exemplo)", city: "São Paulo", description: null, banlek_album_url: null, championship: null, home: { slug: "exemplo-time-a", name: "Time A" }, away: { slug: "exemplo-time-c", name: "Time C" }, cover: img("/fotos/estadio-noite.jpg", 1672, 941, "Estádio"), sample: true },
      { id: "s4", slug: "exemplo-semifinal", title: "Semifinal do torneio", sport: "Futebol", category: "Sub-13", starts_at: day(13, 14), venue_name: "Arena (exemplo)", city: "Diadema", description: null, banlek_album_url: null, championship: { slug: "exemplo-copa", name: "Copa de exemplo", season: "2026" }, home: { slug: "exemplo-time-c", name: "Time C" }, away: { slug: "exemplo-time-b", name: "Time B" }, cover: null, sample: true },
    ]
  : [];
const SAMPLE_MEDIA = previewOn
  ? ["ig-foto-futsal-quadra", "ig-foto-equipe-banco", "ig-foto-beira-do-campo", "ig-arte-pedro-brandao", "ig-arte-bienvenido"].map((n) => img(`/fotos/${n}.jpg`, 480, 640, "Foto do jogo (exemplo)"))
  : [];

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export async function listEvents(): Promise<Result<PublicEvent[]>> {
  const supabase = await db();
  if (!supabase) return { ok: true, data: SAMPLE };
  const { data, error } = await supabase.from("public_events").select(EVENT_COLS).eq("status", "published").order("starts_at", { ascending: false }).limit(200);
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: (data ?? []) as unknown as PublicEvent[] };
}

export async function getEvent(slug: string): Promise<Result<{ event: PublicEvent; media: MediaAsset[] } | null>> {
  const supabase = await db();
  if (!supabase) {
    const ev = SAMPLE.find((e) => e.slug === slug);
    return { ok: true, data: ev ? { event: ev, media: SAMPLE_MEDIA } : null };
  }
  const { data, error } = await supabase.from("public_events").select(EVENT_COLS).eq("slug", slug).eq("status", "published").maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: true, data: null };
  const ev = data as unknown as PublicEvent;
  const m = await supabase.from("event_media").select("sort, media:media_assets(*)").eq("event_id", ev.id).order("sort");
  if (m.error) return { ok: false, error: m.error.message };
  return { ok: true, data: { event: ev, media: (m.data ?? []).map((r) => (r as unknown as { media: MediaAsset }).media).filter(Boolean) } };
}

export async function getTeam(slug: string): Promise<Result<{ team: Team; events: PublicEvent[] } | null>> {
  const supabase = await db();
  if (!supabase) {
    const evs = SAMPLE.filter((e) => e.home?.slug === slug || e.away?.slug === slug);
    const ref = evs.flatMap((e) => [e.home, e.away]).find((t) => t?.slug === slug);
    return { ok: true, data: ref ? { team: { id: slug, slug, name: ref.name, city: null, sport: null, description: null, instagram: null, crest_path: null }, events: evs } : null };
  }
  const t = await supabase.from("teams").select("id, slug, name, city, sport, description, instagram, crest_path").eq("slug", slug).maybeSingle();
  if (t.error) return { ok: false, error: t.error.message };
  if (!t.data) return { ok: true, data: null };
  const team = t.data as Team;
  const e = await supabase.from("public_events").select(EVENT_COLS).eq("status", "published").or(`home_team_id.eq.${team.id},away_team_id.eq.${team.id}`).order("starts_at", { ascending: false });
  if (e.error) return { ok: false, error: e.error.message };
  return { ok: true, data: { team, events: (e.data ?? []) as unknown as PublicEvent[] } };
}

export async function getChampionship(slug: string): Promise<Result<{ championship: Championship; events: PublicEvent[] } | null>> {
  const supabase = await db();
  if (!supabase) {
    const evs = SAMPLE.filter((e) => e.championship?.slug === slug);
    const c = evs[0]?.championship;
    return { ok: true, data: c ? { championship: { id: slug, slug, name: c.name, season: c.season ?? null, sport: null, organizer: null, description: null, cover: null }, events: evs } : null };
  }
  const c = await supabase.from("championships").select("id, slug, name, season, sport, organizer, description, cover:media_assets(*)").eq("slug", slug).maybeSingle();
  if (c.error) return { ok: false, error: c.error.message };
  if (!c.data) return { ok: true, data: null };
  const championship = c.data as unknown as Championship;
  const e = await supabase.from("public_events").select(EVENT_COLS).eq("status", "published").eq("championship_id", championship.id).order("starts_at", { ascending: false });
  if (e.error) return { ok: false, error: e.error.message };
  return { ok: true, data: { championship, events: (e.data ?? []) as unknown as PublicEvent[] } };
}

/* ---------- formatação ---------- */
const TZ = "America/Sao_Paulo";
export const isUpcoming = (e: PublicEvent) => new Date(e.starts_at).getTime() > Date.now() - 3 * 3600_000;
export const fmtDay = (iso: string) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", timeZone: TZ }).format(new Date(iso));
export const fmtMonth = (iso: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: TZ }).format(new Date(iso)).replace(".", "");
export const fmtFull = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
export const matchup = (e: PublicEvent) => (e.home && e.away ? `${e.home.name} x ${e.away.name}` : e.home?.name ?? e.away?.name ?? null);
