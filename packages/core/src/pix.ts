/**
 * Pix "copia e cola" estático (BR Code, padrão EMV do Banco Central), gerado sem intermediário:
 * o dinheiro cai direto na chave da GK. Não há confirmação automática — a equipe confere o
 * extrato e registra o pagamento no GK Admin (mesmo modelo usado na Tranças da Jhenny).
 */
export interface PixInput {
  key: string;
  /** Nome do recebedor: o padrão aceita até 25 caracteres, sem acentos. */
  name: string;
  /** Cidade do recebedor: até 15 caracteres, sem acentos. */
  city: string;
  amountCents?: number;
  /** Identificador do pagamento (até 25 letras e números). Aparece no extrato da GK. */
  txid?: string;
}

const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** Maiúsculas sem acentos e só caracteres aceitos pelo padrão. */
export function pixText(s: string, max: number): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .\-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

/** CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), exigido no campo 63. */
export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function pixPayload({ key, name, city, amountCents, txid }: PixInput): string {
  const k = key.trim();
  if (!k) throw new Error("Chave Pix não configurada");
  const n = pixText(name, 25);
  const c = pixText(city, 15);
  if (!n || !c) throw new Error("Nome e cidade do recebedor são obrigatórios");
  if (amountCents !== undefined && (!Number.isInteger(amountCents) || amountCents <= 0)) throw new Error("Valor inválido");
  const id = (txid ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";

  const body =
    field("00", "01") +
    field("26", field("00", "br.gov.bcb.pix") + field("01", k)) +
    field("52", "0000") +
    field("53", "986") +
    (amountCents ? field("54", (amountCents / 100).toFixed(2)) : "") +
    field("58", "BR") +
    field("59", n) +
    field("60", c) +
    field("62", field("05", id)) +
    "6304";
  return body + crc16(body);
}
