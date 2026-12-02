import { applyBps, assertCents, type Cents } from "./money.ts";
import { splitDeposit, type DepositSplit } from "./deposit.ts";
import type { TravelResult } from "./travel.ts";

/**
 * Modelos de preço configuráveis no GK Admin.
 * - fixed: valor único por unidade contratada
 * - per_athlete: valor por atleta (ex.: Pacote)
 * - per_hour: valor por hora de cobertura
 */
export type PriceModel = "fixed" | "per_athlete" | "per_hour";

/** Item do catálogo como vem do banco (preços nunca ficam fixos no frontend). */
export interface CatalogItem {
  id: string;
  kind: "service" | "product" | "package" | "addon";
  name: string;
  model: PriceModel;
  unitCents: Cents;
  /** Valor mínimo do item (ex.: pacote mínimo de 5 atletas cobrado mesmo com 3). */
  minChargeCents?: Cents;
  active: boolean;
}

export interface CartLine {
  itemId: string;
  quantity: number;
  athletes?: number;
  hours?: number;
  addonIds?: string[];
}

export interface Discount {
  kind: "percent" | "fixed";
  /** percent: pontos-base (10% = 1000); fixed: centavos */
  value: number;
  /** Descontos só valem quando autorizados por alguém da equipe. */
  authorizedBy: string;
  reason?: string;
}

export interface QuoteLine {
  itemId: string;
  name: string;
  detail: string;
  amount: Cents;
  parentItemId?: string;
}

export interface Quote extends DepositSplit {
  lines: QuoteLine[];
  itemsSubtotal: Cents;
  discount: Cents;
  travel: Cents;
  travelStatus: TravelResult["status"];
  /** true quando o deslocamento ainda não foi calculado: total provisório. */
  provisional: boolean;
}

export class PricingError extends Error {}

function lineAmount(item: CatalogItem, line: CartLine): { amount: Cents; detail: string } {
  const q = line.quantity;
  if (!Number.isInteger(q) || q < 1) throw new PricingError(`Quantidade inválida para ${item.name}`);
  let amount: Cents;
  let detail: string;
  switch (item.model) {
    case "fixed":
      amount = item.unitCents * q;
      detail = q > 1 ? `${q} × unidade` : "valor fixo";
      break;
    case "per_athlete": {
      const a = line.athletes ?? 0;
      if (!Number.isInteger(a) || a < 1) throw new PricingError(`Informe a quantidade de atletas para ${item.name}`);
      amount = item.unitCents * a * q;
      detail = `${a} atleta${a > 1 ? "s" : ""}${q > 1 ? ` × ${q}` : ""}`;
      break;
    }
    case "per_hour": {
      const h = line.hours ?? 0;
      if (!(h > 0) || !Number.isInteger(h * 2)) throw new PricingError(`Horas inválidas para ${item.name} (use múltiplos de 0,5)`);
      amount = Math.round(item.unitCents * h) * q;
      detail = `${String(h).replace(".", ",")} h${q > 1 ? ` × ${q}` : ""}`;
      break;
    }
  }
  if (item.minChargeCents != null && amount < item.minChargeCents * q) {
    amount = item.minChargeCents * q;
    detail += " (valor mínimo)";
  }
  return { amount, detail };
}

/**
 * Calcula o orçamento completo. É a mesma regra executada no servidor
 * (função SQL gk.compute_quote); os testes garantem que as duas concordam.
 * Descontos incidem sobre os itens, nunca sobre o deslocamento.
 */
export function computeQuote(
  cart: CartLine[],
  catalog: Map<string, CatalogItem> | CatalogItem[],
  travel: TravelResult,
  discount?: Discount | null,
): Quote {
  const byId = catalog instanceof Map ? catalog : new Map(catalog.map((c) => [c.id, c]));
  if (cart.length === 0) throw new PricingError("O carrinho está vazio");

  const lines: QuoteLine[] = [];
  for (const line of cart) {
    const item = byId.get(line.itemId);
    if (!item || !item.active) throw new PricingError("Item indisponível no catálogo");
    if (item.kind === "addon") throw new PricingError(`${item.name} é um adicional e precisa de um item principal`);
    assertCents(item.unitCents);
    const { amount, detail } = lineAmount(item, line);
    lines.push({ itemId: item.id, name: item.name, detail, amount });

    for (const addonId of line.addonIds ?? []) {
      const addon = byId.get(addonId);
      if (!addon || !addon.active || addon.kind !== "addon") throw new PricingError("Adicional indisponível");
      // adicional herda quantidade/atletas/horas do item principal
      const a = lineAmount(addon, { ...line, addonIds: [] });
      lines.push({ itemId: addon.id, name: addon.name, detail: a.detail, amount: a.amount, parentItemId: item.id });
    }
  }

  const itemsSubtotal = lines.reduce((s, l) => s + l.amount, 0);

  let discountCents = 0;
  if (discount) {
    if (!discount.authorizedBy) throw new PricingError("Desconto sem autorização");
    if (discount.kind === "percent") {
      if (!Number.isInteger(discount.value) || discount.value < 0 || discount.value > 10_000) throw new PricingError("Percentual inválido");
      discountCents = applyBps(itemsSubtotal, discount.value);
    } else {
      assertCents(discount.value, "desconto");
      discountCents = Math.min(discount.value, itemsSubtotal);
    }
  }

  if (travel.status === "out_of_area") {
    throw new PricingError(`Endereço fora da área atendida (${travel.oneWayKm} km; limite ${travel.maxKm} km)`);
  }
  const travelCents = travel.status === "ok" ? travel.fee : 0;
  const total = itemsSubtotal - discountCents + travelCents;

  return {
    lines,
    itemsSubtotal,
    discount: discountCents,
    travel: travelCents,
    travelStatus: travel.status,
    provisional: travel.status === "pending",
    ...splitDeposit(total),
  };
}
