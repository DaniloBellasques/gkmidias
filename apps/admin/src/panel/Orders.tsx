import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { formatBRL, ORDER_STATUS_LABEL, type OrderStatus } from "@gk/core";
import { friendly, supabase } from "../lib/sb";

type Row = {
  id: string; code: string; status: OrderStatus; event_date: string; start_time: string; team: string; opponent: string | null;
  total_cents: number; created_at: string; customer: { name: string } | null;
};

const ORDER: OrderStatus[] = ["requested", "awaiting_deposit", "confirmed", "completed", "declined", "cancelled"];
export const fmtDay = (d: string) => d.split("-").reverse().join("/");

export function Orders() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"" | "open" | OrderStatus>("open");
  const [q, setQ] = useState("");

  const [fresh, setFresh] = useState(false);
  // comprovantes de Pix aguardando a conferência do responsável (aviso interno)
  const [review, setReview] = useState<{ order_id: string }[]>([]);
  useEffect(() => {
    const load = () => supabase!
      .from("orders")
      .select("id, code, status, event_date, start_time, team, opponent, total_cents, created_at, customer:customers(name)")
      .order("event_date", { ascending: true })
      .then(({ data, error }) => (error ? setError(friendly(error.message)) : setRows((data ?? []) as unknown as Row[])))
      .then(() => supabase!.from("payments").select("order_id").eq("status", "under_review"))
      .then((r) => r && !r.error && setReview((r.data ?? []) as { order_id: string }[]));
    void load();
    // pedido feito no site aparece aqui na hora (Supabase Realtime, respeitando as regras de acesso);
    // sem Realtime, a lista também se atualiza ao voltar para a aba
    const ch = supabase!.channel("pedidos").on("postgres_changes", { event: "*", schema: "public", table: "orders" }, (p) => {
      if (p.eventType === "INSERT") setFresh(true);
      void load();
    }).on("postgres_changes", { event: "*", schema: "public", table: "payments" }, () => void load()).subscribe();
    const onFocus = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onFocus);
    return () => { void supabase!.removeChannel(ch); document.removeEventListener("visibilitychange", onFocus); };
  }, []);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (status === "" || (status === "open" ? ["requested", "awaiting_deposit", "confirmed"].includes(r.status) : r.status === status)) &&
        (!t || `${r.code} ${r.team} ${r.opponent ?? ""} ${r.customer?.name ?? ""}`.toLowerCase().includes(t)),
    );
  }, [rows, status, q]);

  const waiting = (rows ?? []).filter((r) => r.status === "requested").length;

  return (
    <section>
      <div className="page-head">
        <h1>Pedidos</h1>
        {waiting > 0 && <span className="status is-pub">{waiting} para aprovar</span>}
        {review.length > 0 && <span className="status is-new" role="status">{review.length === 1 ? "1 comprovante para conferir" : `${review.length} comprovantes para conferir`}</span>}
        {fresh && <span className="status is-new" role="status">Pedido novo chegou</span>}
      </div>
      <div className="filters">
        <label className="grow">
          Buscar
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Código, time ou cliente" />
        </label>
        <label>
          Situação
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="open">Em andamento</option>
            <option value="">Todos</option>
            {ORDER.map((s) => <option key={s} value={s}>{ORDER_STATUS_LABEL[s]}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!rows && !error && <p className="muted">Carregando…</p>}
      {rows && rows.length === 0 && (
        <div className="empty"><p>Nenhum pedido ainda.</p><p className="muted">Os agendamentos feitos no site aparecem aqui.</p></div>
      )}
      {rows && rows.length > 0 && list.length === 0 && <p className="muted">Nenhum pedido com esses filtros.</p>}
      {list.length > 0 && (
        <table className="table">
          <thead><tr><th>Jogo</th><th>Pedido</th><th>Total</th><th>Cliente</th><th>Situação</th></tr></thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{fmtDay(r.event_date)} {r.start_time.slice(0, 5)}</td>
                <td><Link className="row-link" to={`/pedidos/${r.id}`}>{r.team}{r.opponent ? ` x ${r.opponent}` : ""}</Link><span className="muted"> · {r.code}</span></td>
                <td className="nowrap" data-label="Total">{formatBRL(r.total_cents)}</td>
                <td data-label="Cliente">{r.customer?.name ?? "—"}</td>
                <td><span className={`status ${r.status === "requested" ? "is-pub" : ""}`}>{ORDER_STATUS_LABEL[r.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
