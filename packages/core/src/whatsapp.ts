/**
 * Link wa.me com mensagem pronta. Envio é feito pelo próprio cliente —
 * não é automação. A automação real usa a WhatsApp Business Platform
 * (Edge Function `notify`), quando configurada.
 */
export function waLink(phoneDigits: string, message: string): string {
  const digits = phoneDigits.replace(/\D/g, "");
  const full = digits.startsWith("55") ? digits : `55${digits}`;
  return `https://wa.me/${full}?text=${encodeURIComponent(message)}`;
}

export interface BookingMessageData {
  code: string;
  date: string; // YYYY-MM-DD
  startTime: string;
  sport: string;
  category: string;
  team: string;
  opponent?: string;
  championship: string;
  venueName: string;
  format: "package" | "single";
  athletes?: number;
  contactName: string;
}

function brDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function bookingMessage(b: BookingMessageData): string {
  const jogo = b.opponent ? `${b.team} x ${b.opponent}` : b.team;
  const formato = b.format === "package" ? `Pacote${b.athletes ? ` (${b.athletes} atletas)` : ""}` : "Avulso (fotos na Banlek)";
  return [
    `Olá, GK Mídias! Acabei de enviar uma solicitação pelo site.`,
    ``,
    `Pedido: ${b.code}`,
    `Data: ${brDate(b.date)} às ${b.startTime}`,
    `Jogo: ${jogo} — ${b.sport}, ${b.category}`,
    `Campeonato: ${b.championship}`,
    `Local: ${b.venueName}`,
    `Formato: ${formato}`,
    `Responsável: ${b.contactName}`,
  ].join("\n");
}
