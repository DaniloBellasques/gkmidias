import { describe, expect, it } from "vitest";
import { crc16, pixPayload, pixText } from "./pix.ts";

describe("Pix copia e cola", () => {
  it("reproduz o exemplo do manual do BR Code do Banco Central (CRC 1D3D)", () => {
    const p = pixPayload({ key: "123e4567-e12b-12d1-a456-426655440000", name: "Fulano de Tal", city: "BRASILIA" });
    expect(p).toBe(
      "00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913FULANO DE TAL6008BRASILIA62070503***6304" +
        crc16("00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913FULANO DE TAL6008BRASILIA62070503***6304"),
    );
    expect(crc16("00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304")).toBe("1D3D");
  });
  it("inclui valor com duas casas e identificador do pedido", () => {
    const p = pixPayload({ key: "+5511999999999", name: "GK Mídias", city: "São Paulo", amountCents: 4500, txid: "GK-AB12CD" });
    expect(p).toContain("540545.00");
    expect(p).toContain("5909GK MIDIAS");
    expect(p).toContain("6009SAO PAULO");
    expect(p).toContain("62120508GKAB12CD");
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });
  it("corta nome e cidade nos limites do padrão", () => {
    expect(pixText("Jenifer Batista de Oliveira Lima", 25)).toBe("JENIFER BATISTA DE OLIVEI");
    expect(pixText("São Bernardo do Campo", 15)).toBe("SAO BERNARDO DO");
  });
  it("recusa chave vazia e valor inválido", () => {
    expect(() => pixPayload({ key: " ", name: "GK", city: "SP" })).toThrow();
    expect(() => pixPayload({ key: "x", name: "GK", city: "SP", amountCents: 10.5 })).toThrow();
  });
});
