/**
 * Todo valor monetário do sistema é um inteiro em centavos.
 * Nunca usar float para dinheiro: 0.1 + 0.2 !== 0.3.
 */
export type Cents = number;

export function assertCents(value: number, label = "valor"): asserts value is Cents {
  if (!Number.isInteger(value)) throw new Error(`${label} precisa ser inteiro em centavos (recebido ${value})`);
}

/** Multiplica centavos por um fator em pontos-base (1% = 100 bps), arredondando meio para cima. */
export function applyBps(amount: Cents, bps: number): Cents {
  assertCents(amount);
  if (!Number.isInteger(bps)) throw new Error("bps precisa ser inteiro");
  // aritmética inteira; Math.round em .5 positivo arredonda para cima
  return Math.round((amount * bps) / 10_000);
}

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(amount: Cents): string {
  return brl.format(amount / 100);
}

export function reaisToCents(reais: number): Cents {
  return Math.round(reais * 100);
}
