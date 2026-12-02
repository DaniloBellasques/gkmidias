import { applyBps, assertCents, type Cents } from "./money.ts";

/** Regra comercial obrigatória do briefing: 30% de sinal, 70% de saldo. */
export const DEPOSIT_BPS = 3_000;

export interface DepositSplit {
  total: Cents;
  deposit: Cents;
  balance: Cents;
}

/**
 * Sinal = 30% arredondado ao centavo; saldo = total − sinal,
 * para que sinal + saldo seja sempre exatamente o total.
 */
export function splitDeposit(total: Cents): DepositSplit {
  assertCents(total, "total");
  if (total < 0) throw new Error("total não pode ser negativo");
  const deposit = applyBps(total, DEPOSIT_BPS);
  return { total, deposit, balance: total - deposit };
}

export interface PaymentLike {
  kind: "deposit" | "balance" | "other";
  amount: Cents;
  /** Só pagamentos confirmados pelo provedor contam. */
  status: "pending" | "confirmed" | "failed" | "refunded";
}

export interface FinancialPosition {
  contracted: Cents;
  received: Cents;
  outstanding: Cents;
  depositPaid: boolean;
  fullyPaid: boolean;
}

/** Diferencia valor contratado de valor efetivamente recebido. */
export function financialPosition(total: Cents, payments: PaymentLike[]): FinancialPosition {
  const { deposit } = splitDeposit(total);
  let received = 0;
  for (const p of payments) {
    // pendentes e falhos não contam; estornados deixam de contar
    if (p.status === "confirmed") received += p.amount;
  }
  return {
    contracted: total,
    received,
    outstanding: Math.max(0, total - received),
    depositPaid: received >= deposit,
    fullyPaid: received >= total,
  };
}
