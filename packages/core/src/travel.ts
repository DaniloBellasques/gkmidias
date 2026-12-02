import { assertCents, type Cents } from "./money.ts";

/** Configuração editável no GK Admin (tabela travel_settings). */
export interface TravelSettings {
  /** Valor por km rodado, em centavos. */
  perKmCents: Cents;
  /** Quilômetros incluídos sem cobrança (franquia), contados sobre a distância cobrável. */
  freeKm: number;
  /** Taxa mínima quando há cobrança (só se aplica se houver km cobráveis). */
  minFeeCents: Cents;
  /** Cobrar ida e volta (distância × 2). */
  roundTrip: boolean;
  /** Distância máxima atendida (só ida). null = sem limite. */
  maxKm: number | null;
}

/** Exceção configurada para uma região (ex.: cidade com taxa fixa ou isenta). */
export interface TravelException {
  label: string;
  fixedFeeCents: Cents;
}

export type TravelResult =
  | { status: "ok"; oneWayKm: number; billableKm: number; fee: Cents; rule: "franquia" | "por_km" | "taxa_minima" | "excecao"; exceptionLabel?: string }
  | { status: "out_of_area"; oneWayKm: number; maxKm: number }
  | { status: "pending" };

/**
 * Calcula o deslocamento a partir da distância REAL de rota (vinda do provedor de rotas).
 * Sem distância (provedor indisponível ou endereço não encontrado) → "pending":
 * o orçamento mostra "deslocamento a calcular", nunca um valor inventado.
 */
export function computeTravel(
  oneWayKm: number | null | undefined,
  settings: TravelSettings,
  exception?: TravelException | null,
): TravelResult {
  if (oneWayKm == null || !Number.isFinite(oneWayKm) || oneWayKm < 0) return { status: "pending" };
  assertCents(settings.perKmCents, "perKmCents");
  assertCents(settings.minFeeCents, "minFeeCents");

  const km = Math.round(oneWayKm * 10) / 10; // 1 casa decimal

  if (exception) {
    assertCents(exception.fixedFeeCents, "fixedFeeCents");
    return { status: "ok", oneWayKm: km, billableKm: 0, fee: exception.fixedFeeCents, rule: "excecao", exceptionLabel: exception.label };
  }
  if (settings.maxKm != null && km > settings.maxKm) {
    return { status: "out_of_area", oneWayKm: km, maxKm: settings.maxKm };
  }

  const travelled = settings.roundTrip ? km * 2 : km;
  const billableKm = Math.max(0, Math.round((travelled - settings.freeKm) * 10) / 10);
  if (billableKm === 0) return { status: "ok", oneWayKm: km, billableKm: 0, fee: 0, rule: "franquia" };

  const raw = Math.round(billableKm * settings.perKmCents);
  if (raw < settings.minFeeCents) {
    return { status: "ok", oneWayKm: km, billableKm, fee: settings.minFeeCents, rule: "taxa_minima" };
  }
  return { status: "ok", oneWayKm: km, billableKm, fee: raw, rule: "por_km" };
}
