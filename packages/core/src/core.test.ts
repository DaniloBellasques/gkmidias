import { describe, expect, it } from "vitest";
import {
  splitDeposit,
  financialPosition,
  computeTravel,
  computeQuote,
  PricingError,
  canTransition,
  canMoveStage,
  isValidCPF,
  bookingRequestSchema,
  consentSchema,
  waLink,
  type CatalogItem,
  type TravelSettings,
} from "./index.ts";

// Catálogo de TESTE — não são preços reais da GK.
const cobertura: CatalogItem = { id: "11111111-1111-4111-8111-111111111111", kind: "package", name: "Cobertura (teste)", model: "per_athlete", unitCents: 4_000, minChargeCents: 20_000, active: true };
const video: CatalogItem = { id: "22222222-2222-4222-8222-222222222222", kind: "addon", name: "Vídeo (teste)", model: "fixed", unitCents: 15_000, active: true };
const arte: CatalogItem = { id: "33333333-3333-4333-8333-333333333333", kind: "service", name: "Arte (teste)", model: "fixed", unitCents: 5_000, active: true };
const hora: CatalogItem = { id: "44444444-4444-4444-8444-444444444444", kind: "service", name: "Hora (teste)", model: "per_hour", unitCents: 12_000, active: true };
const inativo: CatalogItem = { ...arte, id: "55555555-5555-4555-8555-555555555555", active: false };
const catalog = [cobertura, video, arte, hora, inativo];

const travelCfg: TravelSettings = { perKmCents: 150, freeKm: 20, minFeeCents: 3_000, roundTrip: true, maxKm: 150 };

describe("sinal 30% / saldo 70%", () => {
  it("exemplo do briefing: R$ 1.000 → R$ 300 + R$ 700", () => {
    expect(splitDeposit(100_000)).toEqual({ total: 100_000, deposit: 30_000, balance: 70_000 });
  });
  it("sinal + saldo sempre fecham o total, inclusive com centavos quebrados", () => {
    for (const t of [1, 2, 3, 99, 101, 333, 12_345, 99_999, 1_000_003]) {
      const s = splitDeposit(t);
      expect(s.deposit + s.balance).toBe(t);
    }
    expect(splitDeposit(333).deposit).toBe(100); // 99,9 → 100
  });
  it("rejeita valores não inteiros e negativos", () => {
    expect(() => splitDeposit(10.5)).toThrow();
    expect(() => splitDeposit(-1)).toThrow();
  });
  it("só pagamento confirmado conta como recebido", () => {
    const pos = financialPosition(100_000, [
      { kind: "deposit", amount: 30_000, status: "pending" },
      { kind: "deposit", amount: 30_000, status: "failed" },
    ]);
    expect(pos.received).toBe(0);
    expect(pos.depositPaid).toBe(false);
    const ok = financialPosition(100_000, [{ kind: "deposit", amount: 30_000, status: "confirmed" }]);
    expect(ok).toMatchObject({ received: 30_000, outstanding: 70_000, depositPaid: true, fullyPaid: false });
  });
});

describe("deslocamento", () => {
  it("sem distância real → pendente (nunca inventa valor)", () => {
    expect(computeTravel(null, travelCfg)).toEqual({ status: "pending" });
    expect(computeTravel(Number.NaN, travelCfg)).toEqual({ status: "pending" });
  });
  it("dentro da franquia → zero", () => {
    expect(computeTravel(8, travelCfg)).toMatchObject({ status: "ok", fee: 0, rule: "franquia" }); // 16 km ida+volta
  });
  it("aplica taxa mínima quando o valor por km é menor", () => {
    // 12 km ida → 24 ida+volta → 4 km cobráveis × R$1,50 = R$6 → mínimo R$30
    expect(computeTravel(12, travelCfg)).toMatchObject({ fee: 3_000, rule: "taxa_minima", billableKm: 4 });
  });
  it("cobra por km acima da franquia", () => {
    // 40 km → 80 − 20 = 60 km × 150 = 9.000
    expect(computeTravel(40, travelCfg)).toMatchObject({ fee: 9_000, rule: "por_km", billableKm: 60 });
  });
  it("fora da área", () => {
    expect(computeTravel(151, travelCfg)).toMatchObject({ status: "out_of_area" });
  });
  it("exceção de região sobrepõe a regra", () => {
    expect(computeTravel(40, travelCfg, { label: "São Bernardo", fixedFeeCents: 0 })).toMatchObject({ fee: 0, rule: "excecao" });
  });
});

describe("orçamento", () => {
  const travelOk = computeTravel(40, travelCfg);

  it("soma item por atleta + adicional + item avulso + deslocamento", () => {
    const q = computeQuote(
      [
        { itemId: cobertura.id, quantity: 1, athletes: 10, addonIds: [video.id] },
        { itemId: arte.id, quantity: 2 },
      ],
      catalog,
      travelOk,
    );
    // 10 × 40 = 400; vídeo 150; arte 2 × 50 = 100; deslocamento 90
    expect(q.itemsSubtotal).toBe(65_000);
    expect(q.travel).toBe(9_000);
    expect(q.total).toBe(74_000);
    expect(q.deposit).toBe(22_200);
    expect(q.balance).toBe(51_800);
    expect(q.lines).toHaveLength(3);
    expect(q.provisional).toBe(false);
  });
  it("aplica valor mínimo do item", () => {
    const q = computeQuote([{ itemId: cobertura.id, quantity: 1, athletes: 2 }], catalog, travelOk);
    expect(q.lines[0]?.amount).toBe(20_000);
  });
  it("desconto autorizado incide só nos itens", () => {
    const q = computeQuote([{ itemId: arte.id, quantity: 2 }], catalog, travelOk, { kind: "percent", value: 1_000, authorizedBy: "kaique" });
    expect(q.discount).toBe(1_000);
    expect(q.total).toBe(10_000 - 1_000 + 9_000);
  });
  it("desconto sem autorização é recusado", () => {
    expect(() => computeQuote([{ itemId: arte.id, quantity: 1 }], catalog, travelOk, { kind: "fixed", value: 100, authorizedBy: "" })).toThrow(PricingError);
  });
  it("deslocamento pendente deixa o total provisório", () => {
    const q = computeQuote([{ itemId: arte.id, quantity: 1 }], catalog, computeTravel(null, travelCfg));
    expect(q).toMatchObject({ provisional: true, travel: 0, total: 5_000 });
  });
  it("por hora aceita meia hora", () => {
    const q = computeQuote([{ itemId: hora.id, quantity: 1, hours: 2.5 }], catalog, travelOk);
    expect(q.lines[0]?.amount).toBe(30_000);
    expect(() => computeQuote([{ itemId: hora.id, quantity: 1, hours: 2.3 }], catalog, travelOk)).toThrow(PricingError);
  });
  it("recusa item inativo, adicional solto, carrinho vazio e fora da área", () => {
    expect(() => computeQuote([{ itemId: inativo.id, quantity: 1 }], catalog, travelOk)).toThrow(PricingError);
    expect(() => computeQuote([{ itemId: video.id, quantity: 1 }], catalog, travelOk)).toThrow(PricingError);
    expect(() => computeQuote([], catalog, travelOk)).toThrow(PricingError);
    expect(() => computeQuote([{ itemId: arte.id, quantity: 1 }], catalog, computeTravel(200, travelCfg))).toThrow(/fora da área/);
  });
});

describe("status", () => {
  it("pedido não pula para confirmado sem passar pelo sinal", () => {
    expect(canTransition("requested", "confirmed")).toBe(false);
    expect(canTransition("awaiting_deposit", "confirmed")).toBe(true);
    expect(canTransition("completed", "cancelled")).toBe(false);
  });
  it("produção anda uma etapa por vez", () => {
    expect(canMoveStage("event_done", "in_production")).toBe(true);
    expect(canMoveStage("event_done", "delivered")).toBe(false);
  });
});

describe("validação", () => {
  it("CPF", () => {
    expect(isValidCPF("529.982.247-25")).toBe(true);
    expect(isValidCPF("111.111.111-11")).toBe(false);
    expect(isValidCPF("529.982.247-24")).toBe(false);
  });
  it("pacote exige quantidade de atletas", () => {
    const base = {
      date: "2027-03-14",
      game: { sport: "Futebol", startTime: "09:30", category: "Sub-13", team: "Time A", championship: "Copa", venueName: "Arena", address: "Rua Exemplo, 100 - Cidade" },
      format: "package" as const,
      cart: [{ itemId: cobertura.id, quantity: 1 }],
      contact: { name: "Responsável", whatsapp: "(11) 90000-0000" },
    };
    expect(bookingRequestSchema.safeParse(base).success).toBe(false);
    const ok = bookingRequestSchema.safeParse({ ...base, athletes: 12 });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.contact.whatsapp).toBe("11900000000");
  });
  it("consentimento operacional é obrigatório; divulgação é independente", () => {
    const base = {
      guardian: { name: "Maria da Silva", cpf: "529.982.247-25", relationship: "mae", email: "m@exemplo.com", whatsapp: "11900000000" },
      athletes: [{ name: "João" }],
      termVersionId: cobertura.id,
      marketingConsent: false,
    };
    expect(consentSchema.safeParse({ ...base, operationalConsent: false }).success).toBe(false);
    expect(consentSchema.safeParse({ ...base, operationalConsent: true }).success).toBe(true);
  });
  it("link de WhatsApp com DDI", () => {
    expect(waLink("(11) 93219-1997", "oi")).toBe("https://wa.me/5511932191997?text=oi");
  });
});
