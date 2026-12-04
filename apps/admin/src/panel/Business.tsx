import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { formatBRL, ORDER_STATUS_LABEL, type OrderStatus } from "@gk/core";
import { friendly, supabase } from "../lib/sb";
import { ConfirmButton } from "./EventForm";
import { fmtDay } from "./Orders";

/** Agenda, clientes e financeiro: leitura do mesmo banco do site (sem cópias). Horários sempre no fuso de São Paulo. */
const TZ = "America/Sao_Paulo";
const hm = (d: Date) => d.toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const dayKey = (d: Date) => d.toLocaleDateString("sv-SE", { timeZone: TZ }); // AAAA-MM-DD no fuso de SP
const todaySP = () => dayKey(new Date());
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** "[2026-12-10 21:30:00+00,2026-12-11 02:30:00+00)" → datas. */
export function parseRange(r: string): [Date, Date] {
  const [a, b] = r.replace(/^[[(]|[\])]$/g, "").split(",").map((s) => s.replace(/"/g, "").trim());
  const fix = (s: string) => new Date(s.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
  return [fix(a), fix(b)];
}

type EventRow = {
  id: string; title: string; status: "hold" | "confirmed" | "done" | "cancelled"; period: string; hold_expires_at: string | null;
  order: { id: string; code: string; team: string; opponent: string | null; start_time: string; event_date: string; duration_minutes: number; travel_one_way_minutes: number | null } | null;
};
type Block = { id: string; period: string; reason: string | null; staff_id: string | null };

export function Agenda() {
  const [from, setFrom] = useState(addDays(todaySP(), -7));
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [error, setError] = useState<string | null>(null);
  const to = addDays(from, 63);
  const load = useCallback(async () => {
    const range = `[${from} 00:00 ${TZ},${to} 00:00 ${TZ})`;
    const [a, b] = await Promise.all([
      supabase!.from("events").select("id, title, status, period, hold_expires_at, order:orders(id, code, team, opponent, start_time, event_date, duration_minutes, travel_one_way_minutes)")
        .in("status", ["hold", "confirmed", "done"]).filter("period", "ov", range).order("period"),
      supabase!.from("availability_blocks").select("id, period, reason, staff_id").filter("period", "ov", range).order("period"),
    ]);
    if (a.error || b.error) return setError(friendly((a.error ?? b.error)!.message));
    setEvents((a.data ?? []) as unknown as EventRow[]);
    setBlocks((b.data ?? []) as Block[]);
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const days = useMemo(() => {
    const m = new Map<string, { ev: EventRow[]; bl: Block[] }>();
    const get = (k: string) => m.get(k) ?? (m.set(k, { ev: [], bl: [] }), m.get(k)!);
    for (const e of events ?? []) get(e.order?.event_date ?? dayKey(parseRange(e.period)[0])).ev.push(e);
    for (const b of blocks) get(dayKey(parseRange(b.period)[0])).bl.push(b);
    return [...m.entries()].sort(([x], [y]) => x.localeCompare(y));
  }, [events, blocks]);

  return (
    <section>
      <div className="page-head">
        <h1>Agenda</h1>
        <span className="inline">
          <button type="button" className="btn-quiet" onClick={() => setFrom(addDays(from, -28))}>‹ Antes</button>
          <button type="button" className="btn-quiet" onClick={() => setFrom(addDays(todaySP(), -7))}>Hoje</button>
          <button type="button" className="btn-quiet" onClick={() => setFrom(addDays(from, 28))}>Depois ›</button>
        </span>
      </div>
      <p className="muted">De {fmtDay(from)} a {fmtDay(addDays(to, -1))}. "Horário do jogo" é o que o cliente informou; "reservado" inclui as partidas e o deslocamento de ida e volta.</p>
      <BlockForm onSaved={load} />
      {error && <p className="error" role="alert">{error}</p>}
      {events && days.length === 0 && <p className="muted">Nada na agenda neste período.</p>}
      <ol className="agenda">
        {days.map(([day, { ev, bl }]) => (
          <li key={day} className={`agenda-day ${day === todaySP() ? "is-today" : ""}`}>
            <h2>{new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "long" })}</h2>
            <ul>
              {ev.map((e) => {
                const [a, b] = parseRange(e.period);
                return (
                  <li key={e.id} className={`agenda-item is-${e.status}`}>
                    <span className="agenda-time"><strong>{e.order ? e.order.start_time.slice(0, 5) : hm(a)}</strong><small>reservado {hm(a)}–{hm(b)}</small></span>
                    <span>
                      {e.order ? <Link to={`/pedidos/${e.order.id}`}>{e.order.team}{e.order.opponent ? ` x ${e.order.opponent}` : ""} · {e.order.code}</Link> : e.title}
                      <small className="muted"> {e.status === "hold" ? `Reserva provisória${e.hold_expires_at ? ` até ${new Date(e.hold_expires_at).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}` : e.status === "confirmed" ? "Confirmado (sinal pago)" : "Realizado"}</small>
                    </span>
                  </li>
                );
              })}
              {bl.map((b) => {
                const [a, z] = parseRange(b.period);
                const allDay = hm(a) === "00:00" && hm(z) === "00:00";
                return (
                  <li key={b.id} className="agenda-item is-block">
                    <span className="agenda-time"><strong>{allDay ? "Dia todo" : `${hm(a)}–${hm(z)}`}</strong><small>indisponível</small></span>
                    <span>{b.reason || "Bloqueio de agenda"} <ConfirmButton label="Liberar" confirm="Confirmar" onConfirm={async () => {
                      const { error } = await supabase!.from("availability_blocks").delete().eq("id", b.id);
                      if (error) setError(friendly(error.message)); else await load();
                    }} /></span>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Bloqueio de agenda: o site passa a mostrar o dia (ou o horário) como indisponível. */
function BlockForm({ onSaved }: { onSaved: () => Promise<void> }) {
  const [v, setV] = useState({ date: "", allDay: true, from: "08:00", to: "18:00", reason: "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function save() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) return setMsg({ ok: false, t: "Escolha o dia." });
    if (!v.allDay && !(v.from < v.to)) return setMsg({ ok: false, t: "O horário final precisa ser depois do inicial." });
    const period = v.allDay ? `[${v.date} 00:00 ${TZ},${addDays(v.date, 1)} 00:00 ${TZ})` : `[${v.date} ${v.from} ${TZ},${v.date} ${v.to} ${TZ})`;
    const { error } = await supabase!.from("availability_blocks").insert({ period, reason: v.reason.trim() || null });
    if (error) return setMsg({ ok: false, t: friendly(error.message) });
    setMsg({ ok: true, t: v.allDay ? "Dia bloqueado. O site já mostra a data como indisponível." : "Horário bloqueado. O site mostra o dia como \"a consultar\"." });
    setV({ ...v, reason: "" });
    await onSaved();
  }
  return (
    <form className="form card" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset>
        <legend>Bloquear agenda (folga, outro compromisso)</legend>
        <label>Dia<input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} required /></label>
        <label className="check"><input type="checkbox" checked={v.allDay} onChange={(e) => setV({ ...v, allDay: e.target.checked })} /><span>Dia inteiro</span></label>
        {!v.allDay && <>
          <label>Das<input type="time" value={v.from} onChange={(e) => setV({ ...v, from: e.target.value })} /></label>
          <label>Às<input type="time" value={v.to} onChange={(e) => setV({ ...v, to: e.target.value })} /></label>
        </>}
        <label className="span2">Motivo (só a equipe vê)<input value={v.reason} maxLength={120} onChange={(e) => setV({ ...v, reason: e.target.value })} /></label>
        {msg && <p className={`${msg.ok ? "ok" : "error"} span2`} role={msg.ok ? "status" : "alert"}>{msg.t}</p>}
        <div className="actions span2"><button type="submit" className="btn">Bloquear</button></div>
      </fieldset>
    </form>
  );
}

// ------------------------------------------------------------------ clientes
type Customer = { id: string; name: string; whatsapp: string; email: string | null; created_at: string; orders: { id: string; code: string; status: OrderStatus; event_date: string; total_cents: number }[] };
export function Clients() {
  const [list, setList] = useState<Customer[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void supabase!.from("customers").select("id, name, whatsapp, email, created_at, orders(id, code, status, event_date, total_cents)").order("created_at", { ascending: false }).limit(500)
      .then(({ data, error }) => (error ? setError(friendly(error.message)) : setList((data ?? []) as unknown as Customer[])));
  }, []);
  const shown = (list ?? []).filter((c) => !q || `${c.name} ${c.whatsapp} ${c.email ?? ""}`.toLowerCase().includes(q.toLowerCase().replace(/\D/g, "") || q.toLowerCase()));
  return (
    <section>
      <div className="page-head"><h1>Clientes</h1>{list && <span className="muted">{list.length} cadastrado{list.length === 1 ? "" : "s"}</span>}</div>
      <p className="muted">Cadastrados automaticamente a cada pedido feito no site (o mesmo WhatsApp é o mesmo cliente).</p>
      <label className="search">Pesquisar<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, WhatsApp ou e-mail" /></label>
      {error && <p className="error" role="alert">{error}</p>}
      {list && shown.length === 0 && <p className="muted">Nenhum cliente encontrado.</p>}
      {shown.length > 0 && (
        <table className="table">
          <thead><tr><th>Cliente</th><th>WhatsApp</th><th>Pedidos</th><th>Último pedido</th></tr></thead>
          <tbody>
            {shown.map((c) => {
              const last = [...c.orders].sort((a, b) => b.event_date.localeCompare(a.event_date))[0];
              return (
                <tr key={c.id}>
                  <td>{c.name}{c.email && <small className="muted"> · {c.email}</small>}</td>
                  <td className="nowrap" data-label="WhatsApp"><a href={`https://wa.me/55${c.whatsapp}`} target="_blank" rel="noopener noreferrer">{c.whatsapp.replace(/^(\d\d)(\d{4,5})(\d{4})$/, "($1) $2-$3")}</a></td>
                  <td data-label="Pedidos">{c.orders.length}</td>
                  <td className="nowrap" data-label="Último pedido">{last ? <Link to={`/pedidos/${last.id}`}>{last.code} · {fmtDay(last.event_date)} · {ORDER_STATUS_LABEL[last.status]}</Link> : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ financeiro
type Pay = { id: string; kind: "deposit" | "balance"; amount_cents: number; status: string; provider: string; provider_payment_id: string | null; confirmed_at: string | null; created_at: string; expires_at: string | null; order: { id: string; code: string; team: string; status: OrderStatus } | null };
const PAY_STATUS: Record<string, string> = { confirmed: "Pagamento confirmado", pending: "Aguardando pagamento", under_review: "Aguardando conferência", rejected: "Pagamento recusado", expired: "Vencido", failed: "Falhou", refunded: "Devolvido" };
const PAY_FILTERS = [["todos", "Todos"], ["under_review", "Aguardando conferência"], ["pending", "Aguardando pagamento"], ["confirmed", "Confirmados"], ["rejected", "Recusados"], ["expired", "Vencidos"], ["refunded", "Devolvidos"], ["cancelled", "Pedido cancelado"]] as const;
type Open = { id: string; code: string; team: string; status: OrderStatus; total_cents: number; deposit_cents: number; event_date: string; payments: { amount_cents: number; status: string }[] };
export function Finance() {
  const [pays, setPays] = useState<Pay[] | null>(null);
  const [open, setOpen] = useState<Open[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof PAY_FILTERS)[number][0]>("todos");
  useEffect(() => {
    void (async () => {
      const [a, b] = await Promise.all([
        // linhas reservadas que não chegaram a virar cobrança (sem identificador) ficam de fora
        supabase!.from("payments").select("id, kind, amount_cents, status, provider, provider_payment_id, confirmed_at, created_at, expires_at, order:orders(id, code, team, status)")
          .or("provider_payment_id.not.is.null,provider.in.(manual,pix_direto)").order("created_at", { ascending: false }).limit(300),
        supabase!.from("orders").select("id, code, team, status, total_cents, deposit_cents, event_date, payments(amount_cents, status)").in("status", ["awaiting_deposit", "confirmed"]).order("event_date"),
      ]);
      if (a.error || b.error) return setError(friendly((a.error ?? b.error)!.message));
      setPays((a.data ?? []) as unknown as Pay[]);
      setOpen((b.data ?? []) as unknown as Open[]);
    })();
  }, []);
  const month = todaySP().slice(0, 7);
  const ok = (pays ?? []).filter((p) => p.status === "confirmed");
  const inMonth = ok.filter((p) => p.confirmed_at && dayKey(new Date(p.confirmed_at)).startsWith(month)).reduce((s, p) => s + p.amount_cents, 0);
  const refunded = (pays ?? []).filter((p) => p.status === "refunded").reduce((s, p) => s + p.amount_cents, 0);
  const shown = (pays ?? []).filter((p) => filter === "todos" ? true : filter === "cancelled" ? p.order?.status === "cancelled" || p.order?.status === "declined" : p.status === filter);
  const reviewNow = (pays ?? []).filter((p) => p.status === "under_review").reduce((s, p) => s + p.amount_cents, 0);
  const owed = open.map((o) => ({ ...o, paid: o.payments.filter((p) => p.status === "confirmed").reduce((s, p) => s + p.amount_cents, 0) }));
  const toReceive = owed.reduce((s, o) => s + (o.total_cents - o.paid), 0);
  return (
    <section>
      <div className="page-head"><h1>Financeiro</h1></div>
      <p className="muted">Pix direto na chave da GK, conferidos pelo responsável no pedido. Nada aqui movimenta dinheiro.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="overview">
        <li className="card"><h2>Recebido no mês</h2><p className="big">{formatBRL(inMonth)}</p></li>
        <li className="card"><h2>A receber</h2><p className="big">{formatBRL(toReceive)}</p><small className="muted">{owed.length} pedido{owed.length === 1 ? "" : "s"} aguardando sinal ou saldo</small></li>
        <li className="card"><h2>Para conferir</h2><p className="big">{formatBRL(reviewNow)}</p><small className="muted">comprovantes aguardando conferência</small></li>
        <li className="card"><h2>Devolvido</h2><p className="big">{formatBRL(refunded)}</p><small className="muted">sinais devolvidos em cancelamentos</small></li>
      </ul>
      {owed.length > 0 && (
        <div className="card">
          <h2>Em aberto</h2>
          <table className="table">
            <thead><tr><th>Pedido</th><th>Jogo</th><th>Situação</th><th>Falta</th></tr></thead>
            <tbody>{owed.map((o) => (
              <tr key={o.id}><td><Link to={`/pedidos/${o.id}`}>{o.code}</Link> · {o.team}</td><td className="nowrap" data-label="Jogo">{fmtDay(o.event_date)}</td><td data-label="Situação">{ORDER_STATUS_LABEL[o.status]}</td><td className="nowrap" data-label="Falta">{formatBRL(o.total_cents - o.paid)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <div className="card">
        <div className="page-head"><h2>Pagamentos</h2>
          <label className="inline">Mostrar
            <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
              {PAY_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
        </div>
        {pays && shown.length === 0 && <p className="muted">Nenhum pagamento {filter === "todos" ? "registrado ainda" : "nesta situação"}.</p>}
        {shown.length > 0 && (
          <table className="table">
            <thead><tr><th>Pago em</th><th>Pedido</th><th>Tipo</th><th>Situação</th><th>Valor</th><th>Transação</th></tr></thead>
            <tbody>{shown.map((p) => (
              <tr key={p.id}>
                <td className="nowrap">{p.confirmed_at ? new Date(p.confirmed_at).toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "short", timeStyle: "short" })
                  : p.status === "pending" && p.expires_at ? <span className="muted">vence {new Date(p.expires_at).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })}</span> : "—"}</td>
                <td data-label="Pedido">{p.order ? <><Link to={`/pedidos/${p.order.id}`}>{p.order.code}</Link>{(p.order.status === "cancelled" || p.order.status === "declined") && <small className="muted"> · cancelado</small>}</> : "—"}</td>
                <td data-label="Tipo">{p.kind === "deposit" ? "Sinal" : "Saldo"}</td>
                <td data-label="Situação"><span className={`status${p.status === "confirmed" ? " is-pub" : p.status === "under_review" ? " is-new" : ""}`}>{PAY_STATUS[p.status] ?? p.status}</span></td>
                <td className="nowrap" data-label="Valor">{formatBRL(p.amount_cents)}</td>
                <td data-label="Transação"><small className="muted">{p.provider === "manual" ? "registrado pela equipe" : p.provider === "pix_direto" ? (p.provider_payment_id ? `Pix ${p.provider_payment_id}` : "Pix direto") : p.provider_payment_id ? `Mercado Pago ${p.provider_payment_id}` : "—"}</small></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </section>
  );
}
