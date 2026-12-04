import { useEffect, useState } from "react";
import { normalizePixKey, PIX_KEY_TYPES, pixText, type PixKeyType } from "@gk/core";
import { friendly, SITE_URL, supabase } from "../lib/sb";
import { useRole } from "./Panel";

/**
 * Configurações do negócio, em telas do "Gerenciar Site": Contato, Redes sociais, Configurações comerciais
 * (Pix, prazos) e Configurações de deslocamento.
 * A equipe vê; só o responsável altera (regra do banco). O site usa os valores novos na próxima visita.
 */
type Part = "contato" | "redes" | "comercial" | "deslocamento";
const FIELDS: Record<Part, string[]> = {
  contato: ["whatsapp", "email", "banlek_url"],
  redes: ["instagram", "tiktok", "youtube_url", "facebook_url"],
  comercial: ["pix_auto", "pix_hold_minutes", "pix_key_type", "pix_key", "pix_receiver_name", "pix_city", "cancel_refund_hours", "deposit_link_hours", "min_lead_days", "default_event_minutes", "legal_name", "legal_document"],
  deslocamento: [],
};
const NUMS = ["cancel_refund_hours", "deposit_link_hours", "min_lead_days", "default_event_minutes", "pix_hold_minutes"];
const BOOLS = ["pix_auto"];
const TRAVEL = ["enabled", "method", "origin_cep", "fixed_fee", "base_address", "base_lat", "base_lng", "per_km", "free_km", "min_fee", "max_km", "round_trip"] as const;
const TITLES: Record<Part, string> = { contato: "Contato", redes: "Redes sociais", comercial: "Configurações comerciais", deslocamento: "Configurações de deslocamento" };
const cepMask = (s: string) => { const d = s.replace(/\D/g, "").slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };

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
      if (keys.length) {
        const { data, error } = await supabase!.from("settings").select(keys.join(", ")).maybeSingle();
        if (error) return setError(friendly(error.message));
        const d = (data ?? {}) as unknown as Record<string, string | number | boolean | null>;
        setV(Object.fromEntries(keys.map((k) => [k, BOOLS.includes(k) ? (d[k] ? "1" : "") : d[k] == null ? "" : String(d[k])])));
      } else setV({});
      if (part === "deslocamento") {
        const tr = await supabase!.from("travel_settings").select("enabled, method, origin_cep, fixed_fee_cents, base_address, base_lat, base_lng, per_km_cents, free_km, min_fee_cents, max_km, round_trip").maybeSingle();
        if (tr.error) return setError(friendly(tr.error.message));
        const x = (tr.data ?? {}) as Record<string, string | number | boolean | null>;
        const r = (c: unknown) => (c == null ? "" : (Number(c) / 100).toFixed(2).replace(".", ","));
        setT({ enabled: x.enabled ? "1" : "", method: String(x.method ?? "per_km"), origin_cep: cepMask(String(x.origin_cep ?? "")), fixed_fee: r(x.fixed_fee_cents),
          base_address: String(x.base_address ?? ""), base_lat: x.base_lat == null ? "" : String(x.base_lat), base_lng: x.base_lng == null ? "" : String(x.base_lng),
          per_km: r(x.per_km_cents), free_km: x.free_km == null ? "0" : String(x.free_km), min_fee: r(x.min_fee_cents), max_km: x.max_km == null ? "" : String(x.max_km), round_trip: x.round_trip === false ? "" : "1" });
      }
    })();
  }, [part]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!v) return error ? <p className="error" role="alert">{error}</p> : <p className="muted">Carregando…</p>;
  const set = (k: string) => (e: { target: { value: string } }) => { setSaved(null); setV({ ...v, [k]: e.target.value }); };
  const setTr = (k: (typeof TRAVEL)[number]) => (e: { target: { value: string } }) => { setSaved(null); setT({ ...t!, [k]: e.target.value }); };

  // mesma validação do banco (pix_key_normalize): avisa antes de salvar
  let pixCheck: string | null = null;
  let pixKey: string | null = null;
  if (part === "comercial" && v.pix_key?.trim()) {
    const n = normalizePixKey(v.pix_key_type as PixKeyType, v.pix_key);
    if (n.ok) pixKey = n.key; else pixCheck = n.error;
  }
  if (part === "comercial" && !pixCheck && pixKey && (v.pix_receiver_name?.trim() || v.pix_city?.trim())) {
    if (!pixText(v.pix_receiver_name ?? "", 25) || !pixText(v.pix_city ?? "", 15)) pixCheck = "Informe o nome e a cidade do recebedor, como aparecem no banco.";
  }
  if (part === "comercial" && v.pix_auto && (!v.pix_key?.trim() || !v.pix_receiver_name?.trim() || !v.pix_city?.trim()) && !pixCheck) {
    pixCheck = "Para gerar o Pix na hora, cadastre a chave Pix, o nome e a cidade do recebedor.";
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
    if (v!.pix_hold_minutes && (Number(v!.pix_hold_minutes) < 30 || Number(v!.pix_hold_minutes) > 1440)) return "O tempo para pagar o sinal vai de 30 minutos a 1440 minutos (24 horas).";
    if (part === "deslocamento" && t) {
      const cep = t.origin_cep.replace(/\D/g, "");
      if (t.enabled && cep.length !== 8) return "Informe o CEP de origem (8 números) para ligar a cobrança.";
      if (t.enabled && t.method === "fixed" && !t.fixed_fee.trim()) return "Informe o valor da taxa fixa.";
      if (t.enabled && t.method === "per_km" && !t.per_km.trim()) return "Informe o valor por km.";
    }
    return null;
  }

  async function save() {
    const bad = validate();
    if (bad) return setError(bad);
    setBusy(true); setError(null);
    const row = Object.fromEntries(keys.map((k) => {
      const raw = v![k].trim();
      if (BOOLS.includes(k)) return [k, raw === "1"];
      if (NUMS.includes(k)) return [k, Number(raw)];
      if (raw === "") return [k, null];
      if (k === "whatsapp") return [k, raw.replace(/\D/g, "")];
      if (k === "instagram" || k === "tiktok") return [k, raw.replace(/^@/, "")];
      return [k, raw];
    }));
    if (keys.length) {
      const { error, count } = await supabase!.from("settings").update(row, { count: "exact" }).eq("id", true);
      if (error || count === 0) { setBusy(false); return setError(error ? friendly(error.message) : "Sem permissão: só o responsável altera estas configurações."); }
    }
    if (part === "deslocamento" && t) {
      const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));
      const money = (s: string) => (s.trim() === "" ? null : Math.round(Number(s.replace(/\./g, "").replace(",", ".")) * 100));
      const tr = { enabled: !!t.enabled, method: t.method === "fixed" ? "fixed" : "per_km", origin_cep: t.origin_cep.replace(/\D/g, "") || null,
        fixed_fee_cents: money(t.fixed_fee), base_address: t.base_address.trim() || null, base_lat: num(t.base_lat), base_lng: num(t.base_lng), per_km_cents: money(t.per_km),
        free_km: num(t.free_km) ?? 0, min_fee_cents: money(t.min_fee) ?? 0, max_km: num(t.max_km), round_trip: !!t.round_trip };
      if (Object.values(tr).some((x) => typeof x === "number" && Number.isNaN(x))) { setBusy(false); return setError("Confira os números do deslocamento (use vírgula para centavos)."); }
      const r = await supabase!.from("travel_settings").update(tr, { count: "exact" }).eq("id", true);
      if (r.error || r.count === 0) { setBusy(false); return setError(r.error ? friendly(r.error.message) : "Sem permissão: só o responsável altera estas configurações."); }
    }
    setBusy(false);
    setSaved(part === "deslocamento" ? "Salvo. Vale para os próximos pedidos; os pedidos já feitos mantêm o valor da época." : "Salvo. O site usa os novos valores na próxima visita.");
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
              <legend>Configurações de pagamento (Pix direto na sua conta)</legend>
              <p className="muted span2">O site gera o Pix com esta chave: o dinheiro cai direto na conta ligada a ela, sem intermediário e sem taxa. O cliente envia o comprovante e você confirma no pedido depois de ver o Pix no banco.</p>
              <label>Tipo da chave
                <select value={v.pix_key_type} onChange={set("pix_key_type")}>
                  <option value="">Escolha…</option>
                  {PIX_KEY_TYPES.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </label>
              <label>Chave Pix<input value={v.pix_key} onChange={set("pix_key")} placeholder={PIX_KEY_TYPES.find((k) => k.value === v.pix_key_type)?.placeholder ?? "Escolha o tipo primeiro"} autoComplete="off" spellCheck={false} />
                <small className="muted">{pixKey ? <>Será usada como <strong>{pixKey}</strong>.</> : "Use a chave que já existe na conta da GK."}</small></label>
              <label>Nome do recebedor<input value={v.pix_receiver_name} onChange={set("pix_receiver_name")} placeholder="GK MIDIAS" />
                <small className="muted">{v.pix_receiver_name?.trim() ? <>No Pix: <strong>{pixText(v.pix_receiver_name, 25)}</strong> (até 25 letras, sem acento).</> : "Como aparece na conta do banco."}</small></label>
              <label>Cidade do recebedor<input value={v.pix_city} onChange={set("pix_city")} placeholder="SAO PAULO" />
                <small className="muted">{v.pix_city?.trim() ? <>No Pix: <strong>{pixText(v.pix_city, 15)}</strong> (até 15 letras).</> : "Cidade da conta."}</small></label>
              {pixCheck && <p className="error span2">{pixCheck}</p>}
              <p className="muted span2">Trocar a chave vale só para os próximos Pix. Cada pagamento guarda a chave usada, e toda alteração fica no histórico.</p>
            </fieldset>
            <fieldset disabled={ro}>
              <legend>Pix na hora</legend>
              <label className="check span2"><input type="checkbox" checked={!!v.pix_auto} onChange={(e) => { setSaved(null); setV({ ...v, pix_auto: e.target.checked ? "1" : "" }); }} />
                <span>Mostrar o Pix do sinal logo depois do pedido e guardar o horário enquanto o cliente paga</span></label>
              <label>Tempo para pagar o sinal (minutos)<input inputMode="numeric" value={v.pix_hold_minutes} onChange={set("pix_hold_minutes")} />
                <small className="muted">Mínimo de 30. Quando o cliente envia o comprovante, o horário fica guardado até você conferir.</small></label>
              <p className="muted span2">Desligado, o pedido passa primeiro pela sua aprovação da data, e o Pix aparece para o cliente depois disso.</p>
            </fieldset>
            <fieldset disabled={ro}>
              <legend>Prazos e agenda</legend>
              <label>Devolução do sinal se o cliente cancelar até (horas antes do jogo)<input inputMode="numeric" value={v.cancel_refund_hours} onChange={set("cancel_refund_hours")} /></label>
              <label>Prazo para pagar o sinal depois da aprovação (horas)<input inputMode="numeric" value={v.deposit_link_hours} onChange={set("deposit_link_hours")} /></label>
              <label>Antecedência mínima para agendar (dias)<input inputMode="numeric" value={v.min_lead_days} onChange={set("min_lead_days")} /></label>
              <label>Duração padrão de uma cobertura (min)<input inputMode="numeric" value={v.default_event_minutes} onChange={set("default_event_minutes")} /><small className="muted">Usada quando o serviço não tem duração própria.</small></label>
            </fieldset>
            <fieldset disabled={ro}>
              <legend>Páginas legais</legend>
              <label>Nome nas páginas legais<input value={v.legal_name} onChange={set("legal_name")} placeholder="GK Mídias" /></label>
              <label>CNPJ (opcional)<input value={v.legal_document} onChange={set("legal_document")} placeholder="00.000.000/0000-00" /><small className="muted">Aparece nos Termos e na Política de privacidade.</small></label>
            </fieldset>
          </>
        )}
        {part === "deslocamento" && t && (
          <>
            <fieldset disabled={ro}>
              <legend>Cobrança de deslocamento</legend>
              <label className="check span2"><input type="checkbox" checked={!!t.enabled} onChange={(e) => { setSaved(null); setT({ ...t, enabled: e.target.checked ? "1" : "" }); }} />
                <span>Cobrar deslocamento até o local do jogo</span></label>
              <p className="muted span2">{t.enabled
                ? "Ligado: o site pede o CEP do local, mostra a taxa antes do envio e soma ao total (o sinal de 30% inclui o deslocamento)."
                : "Desligado: o site não pede CEP para o deslocamento, não calcula nem mostra taxa, e o agendamento funciona normalmente."}</p>
              <label>CEP de origem<input inputMode="numeric" value={t.origin_cep} onChange={(e) => { setSaved(null); setT({ ...t, origin_cep: cepMask(e.target.value) }); }} placeholder="00000-000" autoComplete="off" />
                <small className="muted">De onde a equipe sai para os jogos.</small></label>
              <label>Como calcular
                <select value={t.method} onChange={setTr("method")}>
                  <option value="fixed">Taxa fixa por jogo</option>
                  <option value="per_km">Por distância (km de carro)</option>
                </select>
              </label>
            </fieldset>
            {t.method === "fixed" ? (
              <fieldset disabled={ro}>
                <legend>Taxa fixa</legend>
                <label>Valor da taxa (R$)<input inputMode="decimal" value={t.fixed_fee} onChange={setTr("fixed_fee")} placeholder="0,00" /><small className="muted">Cobrada em todo jogo, qualquer que seja o local.</small></label>
              </fieldset>
            ) : (
              <fieldset disabled={ro}>
                <legend>Por distância</legend>
                <label>Valor por km (R$)<input inputMode="decimal" value={t.per_km} onChange={setTr("per_km")} placeholder="0,00" /></label>
                <label>Km sem cobrança<input inputMode="decimal" value={t.free_km} onChange={setTr("free_km")} /></label>
                <label>Taxa mínima (R$)<input inputMode="decimal" value={t.min_fee} onChange={setTr("min_fee")} /></label>
                <label>Distância máxima atendida (km, opcional)<input inputMode="decimal" value={t.max_km} onChange={setTr("max_km")} /></label>
                <label className="check span2"><input type="checkbox" checked={!!t.round_trip} onChange={(e) => setT({ ...t, round_trip: e.target.checked ? "1" : "" })} /><span>Cobrar ida e volta</span></label>
                <p className="muted span2">A distância de carro é calculada pelo OpenRouteService a partir do CEP de origem (precisa da chave ORS_API_KEY no Supabase). Sem a chave, o pedido chega com o deslocamento "a calcular" e a equipe ajusta antes de aprovar.</p>
                <details className="span2">
                  <summary>Coordenadas da base (opcional)</summary>
                  <div className="form-grid">
                    <label>Latitude<input inputMode="decimal" value={t.base_lat} onChange={setTr("base_lat")} placeholder="-23.6939" /></label>
                    <label>Longitude<input inputMode="decimal" value={t.base_lng} onChange={setTr("base_lng")} placeholder="-46.5650" /></label>
                  </div>
                  <small className="muted">Ficam em branco ao trocar o CEP de origem e são preenchidas sozinhas na próxima cotação.</small>
                </details>
              </fieldset>
            )}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {saved && <p className="ok" role="status">{saved}</p>}
        {!ro && <div className="actions"><button type="submit" className="btn" disabled={busy}>{busy ? "Salvando…" : "Salvar"}</button></div>}
      </form>
    </section>
  );
}
