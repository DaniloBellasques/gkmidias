import { useEffect, useState } from "react";
import { pixPayload } from "@gk/core";
import { friendly, supabase } from "../lib/sb";
import { useRole } from "./Panel";

type S = {
  whatsapp: string; email: string; instagram: string; banlek_url: string;
  pix_key: string; pix_receiver_name: string; pix_city: string;
  cancel_refund_hours: string; deposit_link_hours: string; min_lead_days: string;
  legal_name: string; legal_document: string;
};
const KEYS = Object.keys({ whatsapp: 0, email: 0, instagram: 0, banlek_url: 0, pix_key: 0, pix_receiver_name: 0, pix_city: 0, cancel_refund_hours: 0, deposit_link_hours: 0, min_lead_days: 0, legal_name: 0, legal_document: 0 }) as (keyof S)[];
const NUMS: (keyof S)[] = ["cancel_refund_hours", "deposit_link_hours", "min_lead_days"];

/** Configurações do negócio. A equipe vê; só o responsável altera (regra do banco). */
export function Settings() {
  const role = useRole();
  const owner = role === "owner";
  const [v, setV] = useState<S | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase!.from("settings").select(KEYS.join(", ")).maybeSingle().then(({ data, error }) => {
      if (error) return setError(friendly(error.message));
      const d = (data ?? {}) as unknown as Record<string, string | number | null>;
      setV(Object.fromEntries(KEYS.map((k) => [k, d[k] == null ? "" : String(d[k])])) as S);
    });
  }, []);

  if (!v) return error ? <p className="error" role="alert">{error}</p> : <p className="muted">Carregando…</p>;
  const set = (k: keyof S) => (e: { target: { value: string } }) => { setSaved(null); setV({ ...v, [k]: e.target.value }); };

  let pixCheck: string | null = null;
  if (v.pix_key && v.pix_receiver_name && v.pix_city) {
    try { pixPayload({ key: v.pix_key, name: v.pix_receiver_name, city: v.pix_city, amountCents: 100, txid: "TESTE" }); } catch (e) { pixCheck = (e as Error).message; }
  }

  async function save() {
    for (const k of NUMS) if (!/^\d+$/.test(v![k])) return setError("Prazos precisam ser números inteiros.");
    if (v!.email && !/^\S+@\S+\.\S+$/.test(v!.email)) return setError("E-mail inválido.");
    if (v!.banlek_url && !/^https:\/\//.test(v!.banlek_url)) return setError("O link da Banlek precisa começar com https://");
    setBusy(true); setError(null);
    const row = Object.fromEntries(KEYS.map((k) => [k, NUMS.includes(k) ? Number(v![k]) : v![k].trim() === "" ? null : k === "whatsapp" ? v![k].replace(/\D/g, "") : v![k].trim()]));
    const { error, count } = await supabase!.from("settings").update(row, { count: "exact" }).eq("id", true);
    setBusy(false);
    if (error) return setError(friendly(error.message));
    if (count === 0) return setError("Sem permissão: só o responsável altera as configurações.");
    setSaved("Configurações salvas. O site usa os novos valores na próxima visita.");
  }

  const ro = !owner;
  return (
    <section>
      <div className="page-head"><h1>Configurações</h1></div>
      {ro && <p className="notice">Só o responsável altera estas configurações.</p>}
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset disabled={ro}>
          <legend>Pix (recebimento do sinal e do saldo)</legend>
          <label className="span2">Chave Pix<input value={v.pix_key} onChange={set("pix_key")} placeholder="CNPJ, e-mail, telefone ou chave aleatória" autoComplete="off" />
            <small className="muted">Vai dentro do código Pix só para quem tem o link do pedido. Uma chave aleatória evita mostrar CPF ou telefone ao cliente.</small></label>
          <label>Nome do recebedor<input value={v.pix_receiver_name} onChange={set("pix_receiver_name")} placeholder="GK MIDIAS" maxLength={25} /><small className="muted">Até 25 letras, como no banco.</small></label>
          <label>Cidade do recebedor<input value={v.pix_city} onChange={set("pix_city")} placeholder="SAO PAULO" maxLength={15} /></label>
          {pixCheck && <p className="error span2">{pixCheck}</p>}
        </fieldset>

        <fieldset disabled={ro}>
          <legend>Prazos</legend>
          <label>Devolução do sinal se o cliente cancelar até (horas antes do jogo)<input inputMode="numeric" value={v.cancel_refund_hours} onChange={set("cancel_refund_hours")} /></label>
          <label>Prazo para pagar o sinal depois da aprovação (horas)<input inputMode="numeric" value={v.deposit_link_hours} onChange={set("deposit_link_hours")} /></label>
          <label>Antecedência mínima para agendar (dias)<input inputMode="numeric" value={v.min_lead_days} onChange={set("min_lead_days")} /></label>
        </fieldset>

        <fieldset disabled={ro}>
          <legend>Contato e páginas legais</legend>
          <label>WhatsApp com DDD<input inputMode="tel" value={v.whatsapp} onChange={set("whatsapp")} /></label>
          <label>E-mail de atendimento e privacidade<input type="email" value={v.email} onChange={set("email")} /></label>
          <label>Instagram<input value={v.instagram} onChange={set("instagram")} placeholder="gk.midias" /></label>
          <label>Link geral da Banlek<input type="url" value={v.banlek_url} onChange={set("banlek_url")} placeholder="https://…" /></label>
          <label>Nome nas páginas legais<input value={v.legal_name} onChange={set("legal_name")} placeholder="GK Mídias" /></label>
          <label>CNPJ (opcional)<input value={v.legal_document} onChange={set("legal_document")} placeholder="00.000.000/0000-00" /><small className="muted">Aparece nos Termos e na Política de privacidade.</small></label>
        </fieldset>

        {error && <p className="error" role="alert">{error}</p>}
        {saved && <p className="ok" role="status">{saved}</p>}
        {!ro && <div className="actions"><button type="submit" className="btn" disabled={busy}>Salvar configurações</button></div>}
      </form>
    </section>
  );
}
