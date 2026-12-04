import type { SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/**
 * Só a chave pública (anon). Tudo que é sensível fica protegido por RLS e funções no servidor.
 * O cliente é carregado na primeira consulta (import dinâmico): não pesa no primeiro desenho da página.
 */
let client: Promise<SupabaseClient | null> | null = null;
export function db(): Promise<SupabaseClient | null> {
  if (!url || !anon) return Promise.resolve(null);
  client ??= import("@supabase/supabase-js").then(({ createClient }) => createClient(url, anon, { auth: { persistSession: false } }));
  return client;
}
export const isConfigured = !!(url && anon);

/** Pré-visualização: mostra molduras rotuladas onde entram as fotos reais. Nunca vai para produção. */
export const previewFrames = import.meta.env.DEV && import.meta.env.VITE_PREVIEW_FRAMES === "true";

export function mediaUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (path.startsWith("/") || path.startsWith("http")) return path; // pasta local /fotos ou URL completa
  if (!url) return undefined;
  // mesma URL que storage.getPublicUrl gera, sem precisar carregar o cliente
  return `${url.replace(/\/$/, "")}/storage/v1/object/public/media/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export interface PublicSettings {
  businessName: string;
  whatsapp: string | null;
  instagram: string | null;
  email: string | null;
  banlekUrl: string | null;
  minLeadDays: number;
  cancelRefundHours?: number;
  legalName?: string | null;
  legalDocument?: string | null;
  termsVersion?: string;
  depositPercent?: number;
  logoPath?: string | null;
  tiktok?: string | null;
  youtubeUrl?: string | null;
  facebookUrl?: string | null;
  defaultEventMinutes?: number;
  /** Pix na hora: o horário fica guardado e o Pix do sinal (direto na chave da GK) aparece logo após o pedido. */
  pixAuto?: boolean;
  pixHoldMinutes?: number;
  /** Cobrança de deslocamento ligada no Studio, e como é calculada. */
  travelEnabled?: boolean;
  travelMethod?: "fixed" | "per_km";
}

export interface MediaAsset {
  id: string;
  kind: "photo" | "video";
  storage_path: string;
  poster_path: string | null;
  width: number | null;
  height: number | null;
  alt: string;
  caption: string | null;
  sport: string | null;
  event_label: string | null;
  event_date: string | null;
  athlete_id: string | null;
  athlete_label: string | null;
  featured: boolean;
  variants?: number[];
  focal_x?: number;
  focal_y?: number;
  in_portfolio?: boolean;
  webp?: boolean;
  title?: string | null;
}

export interface HeroSlide {
  id: string;
  headline: string;
  subline: string | null;
  focal_x: number;
  focal_y: number;
  media: MediaAsset;
}

export interface CatalogItem {
  id: string;
  kind: "service" | "product" | "package" | "addon";
  name: string;
  slug: string;
  description: string | null;
  category: string | null;
  image_path: string | null;
  model: "fixed" | "per_athlete" | "per_hour";
  unit_cents: number;
  min_charge_cents: number | null;
  duration_minutes: number | null;
  coverage_format: "package" | "single" | null;
  iphone_option: boolean;
  active: boolean;
  image?: MediaAsset | null;
}

export interface Sport {
  id: string;
  name: string;
  categories: string[];
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

function fail<T>(error: string): Result<T> {
  return { ok: false, error };
}

const NOT_CONFIGURED = "O site ainda não está conectado ao banco de dados.";

// configurações e textos: uma consulta por visita, compartilhada entre cabeçalho, rodapé e páginas
let settingsP: Promise<Result<PublicSettings>> | null = null;
export function getSettings(): Promise<Result<PublicSettings>> {
  settingsP ??= (async () => {
    const supabase = await db();
    if (!supabase) return fail<PublicSettings>(NOT_CONFIGURED);
    const { data, error } = await supabase.rpc("get_public_settings");
    return error ? fail<PublicSettings>(error.message) : { ok: true as const, data: data as PublicSettings };
  })();
  return settingsP;
}

export async function getHeroSlides(): Promise<Result<HeroSlide[]>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase
    .from("hero_slides")
    .select("id, headline, subline, focal_x, focal_y, media:media_assets(*)")
    .eq("active", true)
    .order("sort");
  return error ? fail(error.message) : { ok: true, data: (data ?? []) as unknown as HeroSlide[] };
}

export async function getPortfolio(): Promise<Result<MediaAsset[]>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  // só o que a equipe marcou para o portfólio (as fotos das galerias de eventos ficam nas páginas dos eventos)
  const { data, error } = await supabase.from("media_assets").select("*").eq("is_public", true).eq("in_portfolio", true).order("sort").limit(120);
  return error ? fail(error.message) : { ok: true, data: (data ?? []) as MediaAsset[] };
}

export interface TeamMember {
  id: string; name: string; role_label: string | null; bio: string | null; instagram: string | null;
  photo: MediaAsset | null; photo_caption?: string | null; photo2?: MediaAsset | null; photo2_caption?: string | null;
}
export async function getTeam(): Promise<Result<TeamMember[]>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.from("team_members").select("id, name, role_label, bio, instagram, photo_caption, photo2_caption, photo:media_assets!team_members_photo_media_id_fkey(*), photo2:media_assets!team_members_photo2_media_id_fkey(*)").eq("active", true).order("sort");
  return error ? fail(error.message) : { ok: true, data: (data ?? []) as unknown as TeamMember[] };
}
let textsP: Promise<Result<Record<string, string>>> | null = null;
export function getSiteTexts(): Promise<Result<Record<string, string>>> {
  textsP ??= (async () => {
    const supabase = await db();
    if (!supabase) return fail<Record<string, string>>(NOT_CONFIGURED);
    const { data, error } = await supabase.from("site_texts").select("key, value");
    return error ? fail<Record<string, string>>(error.message) : { ok: true as const, data: Object.fromEntries((data ?? []).map((r: { key: string; value: string }) => [r.key, r.value])) };
  })();
  return textsP;
}

export async function getCatalog(): Promise<Result<{ items: CatalogItem[]; addons: { item_id: string; addon_id: string }[] }>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const [items, addons] = await Promise.all([
    supabase.from("catalog_items").select("*, image:media_assets(*)").order("sort"),
    supabase.from("item_addons").select("item_id, addon_id"),
  ]);
  if (items.error) return fail(items.error.message);
  if (addons.error) return fail(addons.error.message);
  return { ok: true, data: { items: items.data as CatalogItem[], addons: addons.data ?? [] } };
}

export async function getSports(): Promise<Result<Sport[]>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.from("sports").select("id, name, categories").order("sort");
  return error ? fail(error.message) : { ok: true, data: (data ?? []) as Sport[] };
}

export type DayStatus = "available" | "check" | "full";
export async function getAvailability(from: string, to: string): Promise<Result<Record<string, DayStatus>>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("get_availability", { from_date: from, to_date: to });
  if (error) return fail(error.message);
  const map: Record<string, DayStatus> = {};
  for (const r of (data ?? []) as { day: string; status: DayStatus }[]) map[r.day] = r.status;
  return { ok: true, data: map };
}

export interface TravelQuoteResponse {
  status: "ok" | "pending" | "out_of_area";
  travelQuoteId?: string;
  resolvedAddress?: string;
  oneWayKm?: number;
  feeCents?: number;
  reason?: string;
}
export async function quoteTravel(address: string): Promise<Result<TravelQuoteResponse>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.functions.invoke("travel-quote", { body: { address } });
  if (error) return { ok: true, data: { status: "pending", reason: "Não foi possível calcular o deslocamento agora" } };
  return { ok: true, data: data as TravelQuoteResponse };
}

export interface ServerQuote {
  lines: { itemId: string; name: string; detail: string; amount: number; parentItemId?: string }[];
  itemsSubtotal: number;
  discount: number;
  travel: number;
  travelStatus: "ok" | "pending" | "out_of_area";
  travelRule?: string;
  provisional: boolean;
  total: number;
  deposit: number;
  balance: number;
}
export async function previewQuote(cart: unknown, travelQuoteId: string | null): Promise<Result<ServerQuote>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("quote_preview", { cart, travel_quote_id: travelQuoteId });
  return error ? fail(error.message) : { ok: true, data: data as ServerQuote };
}

export interface BookingResult { code: string; token: string; quote: ServerQuote; status: "requested" | "awaiting_deposit"; holdUntil: string | null }
export async function submitBooking(payload: unknown): Promise<Result<BookingResult>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("create_booking_request", { payload });
  return error ? fail(error.message) : { ok: true, data: data as BookingResult };
}

/**
 * Pix direto na chave da GK para o que falta pagar (sinal ou saldo). O código copia e cola é montado no servidor,
 * com o valor gravado no pedido: o navegador não escolhe valor nem chave.
 */
export interface PixPayment {
  paymentId: string;
  kind: "deposit" | "balance";
  status: "pending" | "under_review";
  amount: number;
  pixCopyPaste?: string | null;
  receiverName: string | null;
  txid: string | null;
  expiresAt: string | null;
  proofSent: boolean;
  rejectedNote?: string | null;
}
export async function preparePix(code: string, token: string): Promise<Result<PixPayment>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("prepare_pix_payment", { order_code: code, token });
  return error ? fail(error.message) : { ok: true, data: data as PixPayment };
}

/** Envia o comprovante (foto ou PDF). O pagamento fica "aguardando conferência" até a GK confirmar. */
export async function sendPaymentProof(code: string, token: string, file: File): Promise<Result<{ status: string }>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const form = new FormData();
  form.append("code", code);
  form.append("token", token);
  form.append("file", file);
  const { data, error } = await supabase.functions.invoke("payment-proof", { body: form });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    return fail((body as { error?: string } | null)?.error ?? "Não foi possível enviar o comprovante agora. Tente de novo.");
  }
  return { ok: true, data: data as { status: string } };
}

export async function getOrder(code: string, token: string): Promise<Result<Record<string, unknown>>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("get_order_for_customer", { order_code: code, token });
  return error ? fail(error.message) : { ok: true, data: data as Record<string, unknown> };
}

export interface PaymentInfo {
  refundHours: number;
  refundUntil: string;
  cancellable: boolean;
  due: null | {
    kind: "deposit" | "balance";
    amount: number;
    deadline: string | null;
    /** Pix na hora ligado no Studio */
    auto?: boolean;
    pix: null | { key: string; name: string; city: string; txid: string };
  };
}
export async function getPaymentInfo(code: string, token: string): Promise<Result<PaymentInfo>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("get_order_payment_info", { order_code: code, token });
  return error ? fail(error.message) : { ok: true, data: data as PaymentInfo };
}

export async function getActiveTerm(): Promise<Result<{ id: string; version: string; title: string; body_markdown: string } | null>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.from("consent_terms").select("id, version, title, body_markdown").eq("active", true).maybeSingle();
  return error ? fail(error.message) : { ok: true, data };
}

export async function signConsent(payload: unknown): Promise<Result<Record<string, unknown>>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.rpc("sign_consent", { payload, user_agent: navigator.userAgent });
  return error ? fail(error.message) : { ok: true, data: data as Record<string, unknown> };
}

/** Imagens fixas da página inicial trocadas pelo Studio (retrato da seção de serviços, fundo da chamada final). */
export async function getSiteImages(): Promise<Result<Record<string, MediaAsset>>> {
  const supabase = await db();
  if (!supabase) return fail(NOT_CONFIGURED);
  const { data, error } = await supabase.from("site_images").select("key, media:media_assets(*)");
  if (error) return fail(error.message);
  const rows = (data ?? []) as unknown as { key: string; media: MediaAsset | null }[];
  return { ok: true, data: Object.fromEntries(rows.filter((r) => r.media).map((r) => [r.key, r.media!])) };
}
