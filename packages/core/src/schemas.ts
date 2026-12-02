import { z } from "zod";

/** CPF com dígitos verificadores. Aceita com ou sem máscara. */
export function isValidCPF(input: string): boolean {
  const d = input.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}

const phoneBR = z
  .string()
  .transform((s) => s.replace(/\D/g, ""))
  .refine((s) => s.length === 10 || s.length === 11, "Informe o WhatsApp com DDD");

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido");

export const coverageFormat = z.enum(["package", "single"]);

/** Etapas 1–6 do agendamento público (referência: GHC /agenda). */
export const bookingRequestSchema = z
  .object({
    date: isoDate,
    game: z.object({
      sport: z.string().min(1, "Escolha o esporte"),
      startTime: time,
      category: z.string().min(1, "Informe a categoria"),
      team: z.string().trim().min(2, "Informe o clube ou time"),
      opponent: z.string().trim().max(120).optional().or(z.literal("")),
      championship: z.string().trim().min(2, "Informe o campeonato"),
      venueName: z.string().trim().min(2, "Informe o local"),
      address: z.string().trim().min(8, "Informe o endereço completo"),
      lat: z.number().min(-90).max(90).optional(),
      lng: z.number().min(-180).max(180).optional(),
    }),
    format: coverageFormat,
    athletes: z.number().int().min(1).max(200).optional(),
    cart: z
      .array(
        z.object({
          itemId: z.string().uuid(),
          quantity: z.number().int().min(1).max(50),
          athletes: z.number().int().min(1).max(200).optional(),
          hours: z.number().positive().max(24).optional(),
          addonIds: z.array(z.string().uuid()).max(20).optional(),
        }),
      )
      .min(1, "Escolha ao menos um serviço"),
    contact: z.object({
      name: z.string().trim().min(3, "Informe seu nome"),
      whatsapp: phoneBR,
      email: z.string().email("E-mail inválido").optional().or(z.literal("")),
      notes: z.string().trim().max(1000).optional().or(z.literal("")),
    }),
  })
  .refine((v) => v.format !== "package" || (v.athletes ?? 0) >= 1, {
    message: "Informe a quantidade de atletas do pacote",
    path: ["athletes"],
  });

export type BookingRequest = z.infer<typeof bookingRequestSchema>;

export const RELATIONSHIPS = ["mae", "pai", "avo", "tutor_legal", "outro_responsavel"] as const;

/** Autorização digital de imagem (referência: GHC /termo). */
export const consentSchema = z.object({
  guardian: z.object({
    name: z.string().trim().min(5, "Nome completo do responsável"),
    cpf: z.string().refine(isValidCPF, "CPF inválido"),
    relationship: z.enum(RELATIONSHIPS),
    email: z.string().email("E-mail inválido"),
    whatsapp: phoneBR,
  }),
  athletes: z
    .array(
      z.object({
        name: z.string().trim().min(3, "Nome do atleta"),
        birthDate: isoDate.optional(),
        team: z.string().trim().max(120).optional(),
        jerseyNumber: z.string().trim().max(4).optional(),
      }),
    )
    .min(1, "Cadastre ao menos um atleta")
    .max(10),
  termVersionId: z.string().uuid(),
  /** Obrigatório: registro, edição e entrega. */
  operationalConsent: z.literal(true, { message: "É preciso aceitar o termo para registrar e entregar as fotos" }),
  /** Opcional e independente: divulgação institucional. */
  marketingConsent: z.boolean(),
});

export type ConsentInput = z.infer<typeof consentSchema>;
