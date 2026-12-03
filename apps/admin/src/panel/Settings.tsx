import { useEffect, useState } from "react";
import { pixPayload } from "@gk/core";
import { friendly, SITE_URL, supabase } from "../lib/sb";
import { useRole } from "./Panel";

/**
 * Configurações do negócio, em três telas do "Gerenciar Site": Contato, Redes sociais e Configurações comerciais.
 * A equipe vê; só o responsável altera (regra do banco). O site usa os valores novos na próxima visita.
 */
type Part = "contato" | "redes" | "comercial";
const FIELDS: Record<Part, string[]> = {
  contato: ["whatsapp", "email", "banlek_url"],
  redes: ["instagram", "tiktok", "youtube_url", "facebook_url"],
  comercial: ["pix_key", "pix_receiver_name", "pix_city", "cancel_refund_hours", "deposit_link_hours", "min_lead_days", "default_event_minutes", "legal_name", "legal_document"],
};
const NUMS = ["cancel_refund_hours", "deposit_link_hours", "min_lead_days", "default_event_minutes"];
const TRAVEL = ["base_address", "base_lat", "base_lng", "per_km", "free_km", "min_fee", "max_km", "round_trip"] as const;
const TITLES: Record<Part, string> = { contato: "Contato", redes: "Redes sociais", comercial: "Configurações comerciais" };

export function Settings({ part }: { part: Part }) {
  const owner = useRole() === "owner";
  const keys = FIELDS[part];
  const [v, setV] = useState<Record<string, string> | null>(null);
  const [t, setT] = useState<Record<string, string> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase!.from("settings").select(keys.join(", ")).maybeSingle();
      if (error) return setError(friendly(error.message));
      const d = (data ?? {}) as unknown as Record<string, string | number | null>;
      setV(Object.fromEntries(keys.map((k) => [k, d[k] == null ? "" : String(d[k])])));
      if (part === "comercial") {
        const tr = await supabase!.from("travel_settings").select("base_address, base_lat, base_lng, per_km_cents, free_km, min_fee_cents, max_km, round_trip").maybeSingle();
        const x = (tr.data ?? {}) as Record<string, string | number | boolean | null>;
        const r = (c: unknown) => (c == null ? "" : (Number(c) / 100).toFixed(2).replace(".", ","));
        setT({ base_address: String(x.base_address ?? ""), base_lat: x.base_lat == null ? "" : String(x.base_lat), base_lng: x.base_lng == null ? "" : String(x.base_lng),
          per_km: r(x.per_km_cents), free_km: x.free_km == null ? "0" : String(x.free_km), min_fee: r(x.min_fee_cents), max_km: x.max_km == null ? "" : String(x.max_km), round_trip: x.round_trip === false ? "" : "1" });
      }
    })();
  }, [part]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!v) return error ? <p className="error" role="alert">{error}</p> : <p className="muted">Carregando…</p>;
  const set = (k: string) => (e: { target: { value: string } }) => { setSaved(null); setV({ ...v, [k]: e.target.value }); };
  const setTr = (k: (typeof TRAVEL)[number]) => (e: { target: { value: string } }) => { setSaved(null); setT({ ...t!, [k]: e.target.value }); };

  let pixCheck: string | null = null;
  if (part === "comercial" && v.pix_key && v.pix_receiver_name && v.pix_city) {
    try { pixPayload({ key: v.pix_key, name: v.pix_receiver_name, city: v.pix_city, amountCents: 100, txid: "TESTE" }); } catch (e) { pixCheck = (e as Error).message; }
  }

  function validate(): string | null {
    for (const k of keys.filter((k) => NUMS.includes(k))) if (!/^\d+$/.test(v![k])) return "Prazos e durações precisam ser números inteiros.";
    if (v!.email && !/^\S+@\S+\.\S+$/.test(v!.email)) return "E-mail inválido.";
    if (v!.banlek_url && !/^https:\/\//.test(v!.banlek_url)) return "O link da Banlek precisa começar com https://";
    if (v!.instagram && !/^@?[A-Za-z0-9._]{1,30}$/.test(v!.instagram)) return "Instagram: só o nome de usuário, sem o link.";
    if (v!.tiktok && !/^@?[A-Za-z0-9._]{1,30}$/.test(v!.tiktok)) return "TikTok: só o nome de usuário, sem o link.";
    if (v!.youtube_url && !/^https:\/\/(www\.)?youtube\.com\//.test(v!.youtube_url)) return "YouTube: cole o link do canal (https://www.youtube.com/…).";
    if (v!.facebook_url && !/^https:\/\/(www\.)?facebook\.com\//.test(v!.facebook_url)) return "Facebook: cole o link da página (https://www.facebook.com/…).";
    if (pixCheck) return pixCheck;
    return null;
  }

  async function save() {
    const bad = validate();
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const row = Object.fromEntries(keys.map((k) => {
      const raw = v![k].trim();
      if (NUMS.includes(k)) return [k, Number(raw)];
      if (raw === "") return [k, null];
      if (k === "whatsapp") return [k, raw.replace(/\D/g, "")];
      if (k === "instagram" || k === "tiktok") return [k, raw.replace(/^@/, "")];
      return [k, raw];
    }));
    const { error, count } = await supabase!.from("settings").update(row, { count: "exact" }).eq("id", true);
    if (error || count === 0) { setBusy(false); return setError(error ? friendly(error.message) : "Sem permissão: só o responsável altera estas configurações."); }
    if (part === "comercial" && t) {
      const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
      const money = (s: string) => (s.trim() === "" ? null : Math.round(Number(s.replace(/\./g, "").replace(",", ".")) * 100));
      const tr = { base_address: t.base_address.trim() || null, base_lat: num(t.base_lat), base_lng: num(t.base_lng), per_km_cents: money(t.per_km),
        free_km: num(t.free_km) ?? 0, min_fee_cents: money(t.min_fee) ?? 0, max_km: num(t.max_km), round_trip: !!t.round_trip };
      if (Object.values(tr).some((x) => typeof x === "number" && Number.isNaN(x))) { setBusy(false); return setError("Confira os números do deslocamento (use vírgula para centavos)."); }
      const r = await supabase!.from("travel_settings").update(tr).eq("id", true);
      if (r.error) { setBusy(false); return setError(friendly(r.error.message)); }
    }
    setBusy(false);
    setSaved("Salvo. O site usa os novos valores na próxima visita.");
  }

  const ro = !owner;
  return (
    <section>
      <div className="page-head"><h1>{TITLES[part]}</h1>{SITE_URL && <a className="btn-quiet" href={SITE_URL} target="_blank" rel="noopener noreferrer">Visualizar site</a>}</div>
      {ro && <p className="notice">Só o responsável altera estas configurações.</p>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {part === "contato" && (
          <fieldset disabled={ro}>
            <legend>Atendimento</legend>
            <label>WhatsApp com DDD<input inputMode="tel" value={v.whatsapp} onChange={set("whatsapp")} /><small className="muted">Botões de WhatsApp do site e mensagens dos pedidos.</small></label>
            <label>E-mail de atendimento e privacidade<input type="email" value={v.email} onChange={set("email")} /></label>
            <label className="span2">Link geral da Banlek (compra de fotos)<input type="url" value={v.banlek_url} onChange={set("banlek_url")} placeholder="https://…" /></label>
          </fieldset>
        )}
        {part === "redes" && (
          <fieldset disabled={ro}>
            <legend>Perfis mostrados no rodapé do site</legend>
            <label>Instagram<input value={v.instagram} onChange={set("instagram")} placeholder="gk.midias" /></label>
            <label>TikTok<input value={v.tiktok} onChange={set("tiktok")} placeholder="usuário (opcional)" /></label>
            <label>YouTube<input type="url" value={v.youtube_url} onChange={set("youtube_url")} placeholder="https://www.youtube.com/@… (opcional)" /></label>
            <label>Facebook<input type="url" value={v.facebook_url} onChange={set("facebook_url")} placeholder="https://www.facebook.com/… (opcional)" /></label>
          </fieldset>
        )}
        {part === "comercial" && (
          <>
            <fieldset disabled={ro}>
              <legend>Pix (recebimento do sinal e do saldo)</legend>
              <label className="span2">Chave Pix<input value={v.pix_key} onChange={set("pix_key")} placeholder="CNPJ, e-mail, telefone ou chave aleatória" autoComplete="off" />
                <small className="muted">Vai dentro do código Pix só para quem tem o link do pedido. Uma chave aleatória evita mostrar CPF ou telefone ao cliente.</small></label>
              <label>Nome do recebedor<input value={v.pix_receiver_name} onChange={set("pix_receiver_name")} placeholder="GK MIDIAS" maxLength={25} /><small className="muted">Até 25 letras, como no banco.</small></label>
              <label>Cidade do recebedor<input value={v.pix_city} onChange={set("pix_city")} placeholder="SAO PAULO" maxLength={15} /></label>
              {pixCheck && <p className="error span2">{pixCheck}</p>}
            </fieldset>
            <fieldset disabled={ro}>
              <legend>Prazos e agenda</legend>
              <label>Devolução do sinal se o cliente cancelar até (horas antes do jogo)<input inputMode="numeric" value={v.cancel_refund_hours} onChange={set("cancel_refund_hours")} /></label>
              <label>Prazo para pagar o sinal depois da aprovação (horas)<input inputMode="numeric" value={v.deposit_link_hours} onChange={set("deposit_link_hours")} /></label>
              <label>Antecedência mínima para agendar (dias)<input inputMode="numeric" value={v.min_lead_days} onChange={set("min_lead_days")} /></label>
              <label>Duração padrão de uma cobertura (min)<input inputMode="numeric" value={v.default_event_minutes} onChange={set("default_event_minutes")} /><small className="muted">Usada quando o serviço não tem duração própria.</small></label>
            </fieldset>
            {t && (
              <fieldset disabled={ro}>
                <legend>Deslocamento</legend>
                <label className="span2">Endereço de saída (base)<input value={t.base_address} onChange={setTr("base_address")} placeholder="Rua, número, bairro, cidade" /></label>
                <label>Latitude da base<input inputMode="decimal" value={t.base_lat} onChange={setTr("base_lat")} placeholder="-23.6939" /></label>
                <label>Longitude da base<input inputMode="decimal" value={t.base_lng} onChange={setTr("base_lng")} placeholder="-46.5650" /><small className="muted">No Google Maps, clique com o botão direito no endereço e copie os números.</small></label>
                <label>Valor por km (R$)<input inputMode="decimal" value={t.per_km} onChange={setTr("per_km")} placeholder="1,50" /></label>
                <label>Km sem cobrança<input inputMode="decimal" value={t.free_km} onChange={setTr("free_km")} /></label>
                <label>Taxa mínima (R$)<input inputMode="decimal" value={t.min_fee} onChange={setTr("min_fee")} /></label>
                <label>Distância máxima atendida (km, opcional)<input inputMode="decimal" value={t.max_km} onChange={setTr("max_km")} /></label>
                <label className="check span2"><input type="checkbox" checked={!!t.round_trip} onChange={(e) => setT({ ...t, round_trip: e.target.checked ? "1" : "" })} /><span>Cobrar ida e volta</span></label>
                <p className="muted span2">Sem valor por km ou sem as coordenadas, o site mostra o deslocamento como "a calcular" e a equipe ajusta no pedido.</p>
              </fieldset>
            )}
            <fieldset disabled={ro}>
              <legend>Páginas legais</legend>
              <label>Nome nas páginas legais<input value={v.legal_name} onChange={set("legal_name")} placeholder="GK Mídias" /></label>
              <label>CNPJ (opcional)<input value={v.legal_document} onChange={set("legal_document")} placeholder="00.000.000/0000-00" /><small className="muted">Aparece nos Termos e na Política de privacidade.</small></label>
            </fieldset>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {saved && <p className="ok" role="status">{saved}</p>}
        {!ro && <div className="actions"><button type="submit" className="btn" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button></div>}
      </form>
    </section>
  );
}
