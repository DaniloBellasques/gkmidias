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

/** Tipos de chave Pix aceitos (DICT do Banco Central). */
export type PixKeyType = "cpf" | "cnpj" | "phone" | "email" | "evp";
export const PIX_KEY_TYPES: { value: PixKeyType; label: string; placeholder: string }[] = [
  { value: "cpf", label: "CPF", placeholder: "000.000.000-00" },
  { value: "cnpj", label: "CNPJ", placeholder: "00.000.000/0000-00" },
  { value: "phone", label: "Celular", placeholder: "(11) 99999-9999" },
  { value: "email", label: "E-mail", placeholder: "financeiro@exemplo.com.br" },
  { value: "evp", label: "Chave aleatória", placeholder: "123e4567-e89b-12d3-a456-426614174000" },
];

export function cpfValid(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (len: number) => {
    let s = 0;
    for (let i = 0; i < len; i++) s += Number(d[i]) * (len + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

export function cnpjValid(d: string): boolean {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (w: number[]) => {
    const s = w.reduce((acc, wi, i) => acc + Number(d[i]) * wi, 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return dv([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12]) && dv([6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13]);
}

/**
 * Chave no formato do DICT (o mesmo que o banco guarda). Mesma regra da função pix_key_normalize do banco,
 * que é quem decide de verdade; aqui serve para avisar o erro antes de salvar.
 */
export function normalizePixKey(type: PixKeyType | "" | null | undefined, raw: string): { ok: true; key: string } | { ok: false; error: string } {
  const k = raw.trim();
  let d = k.replace(/\D/g, "");
  if (!k) return { ok: false, error: "Informe a chave Pix" };
  switch (type) {
    case "cpf":
      return cpfValid(d) ? { ok: true, key: d } : { ok: false, error: "CPF inválido: confira os 11 números da chave" };
    case "cnpj":
      return cnpjValid(d) ? { ok: true, key: d } : { ok: false, error: "CNPJ inválido: confira os 14 números da chave" };
    case "phone":
      if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
      return (d.length === 10 || d.length === 11) && d[0] !== "0"
        ? { ok: true, key: `+55${d}` }
        : { ok: false, error: "Celular inválido: informe DDD e número (ex.: 11 99999-9999)" };
    case "email": {
      const e = k.toLowerCase();
      return e.length <= 77 && /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e) ? { ok: true, key: e } : { ok: false, error: "E-mail inválido para chave Pix" };
    }
    case "evp": {
      const e = k.toLowerCase();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(e) ? { ok: true, key: e } : { ok: false, error: "Chave aleatória inválida: são 32 letras e números com hífens" };
    }
    default:
      return { ok: false, error: "Escolha o tipo da chave Pix (CPF, CNPJ, celular, e-mail ou aleatória)" };
  }
}
