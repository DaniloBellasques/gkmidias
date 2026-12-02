import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
/** Chave pública: a proteção dos dados é feita pelas regras (RLS) do banco. */
export const supabase = url && anon ? createClient(url, anon) : null;
export const SUPABASE_URL = url ?? "";
/** Endereço do site público, para mostrar o link de cada página. */
export const SITE_URL = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? "").replace(/\/$/, "");

export const BUCKET = "media";
export const publicUrl = (path: string) => `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;

export interface Team { id: string; slug: string; name: string; short_name: string | null; city: string | null; sport: string | null; instagram: string | null; description: string | null; is_public: boolean }
export interface Championship { id: string; slug: string; name: string; season: string | null; sport: string | null; organizer: string | null; description: string | null; is_public: boolean }
export interface EventRow {
  id: string; slug: string; title: string; sport: string | null; category: string | null; starts_at: string;
  venue_name: string | null; city: string | null; championship_id: string | null; home_team_id: string | null; away_team_id: string | null;
  description: string | null; cover_media_id: string | null; banlek_album_url: string | null; status: "draft" | "published"; published_at: string | null; updated_at: string;
}
export interface Media { id: string; storage_path: string; width: number | null; height: number | null; alt: string; is_public: boolean; in_portfolio?: boolean; variants?: number[] }
export interface GalleryItem { sort: number; media: Media }

/** Mensagens de erro do banco em português, para quem usa o painel. */
export function friendly(msg: string): string {
  if (/duplicate key.*slug/i.test(msg)) return "Já existe um cadastro com esse endereço. Mude o endereço da página.";
  if (/slug_check|violates check constraint.*slug/i.test(msg)) return "Endereço inválido: use só letras minúsculas, números e hífens.";
  if (/banlek_album_url/i.test(msg)) return "O link da Banlek precisa começar com https://";
  if (/home_team_id.*away_team_id|public_events_check/i.test(msg)) return "Escolha equipes diferentes para mandante e visitante.";
  if (/row-level security|permission denied/i.test(msg)) return "Sem permissão. Confira se o seu acesso está cadastrado na equipe.";
  if (/Failed to fetch|NetworkError/i.test(msg)) return "Sem conexão com o servidor. Tente de novo.";
  return msg;
}
