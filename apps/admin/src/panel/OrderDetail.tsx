import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { formatBRL, ORDER_STATUS_LABEL, waLink, type OrderStatus } from "@gk/core";
import { friendly, SITE_URL, supabase } from "../lib/sb";
import { fmtDay } from "./Orders";
import { useRole } from "./Panel";

type Order = {
  id: string; code: string; status: OrderStatus; format: "package" | "single"; sport: string; category: string; team: string;
  opponent: string | null; championship: string; venue_name: string; address: string; event_date: string; start_time: string;
  athletes_count: number | null; travel_status: "ok" | "pending" | "out_of_area"; items_subtotal_cents: number; discount_cents: number;
  travel_cents: number; total_cents: number; deposit_cents: number; balance_cents: number; customer_notes: string | null;
  terms_version: string | null; terms_accepted_at: string | null; duration_minutes: number;
  travel_one_way_km: number | null; travel_one_way_minutes: number | null; travel_rule: string | null; venue_cep: string | null;
  roster: { athlete: { name: string; jersey_number: string | null } | null }[];
  customer: { name: string; whatsapp: string; email: string | null } | null;
};
type Item = { name: string; detail: string; amount_cents: number; parent_id: string | null };
type Payment = { id: string; kind: "deposit" | "balance" | "other"; amount_cents: number; status: string; provider: string; provider_payment_id: string | null; manual_note: string | null; confirmed_at: string | null; created_at: string; expires_at: string | null;
  pix_key: string | null; pix_txid: string | null; proof_path: string | null; proof_mime: string | null; proof_submitted_at: string | null; review_note: string | null; reviewed_at: string | null };
type History = { id: number; to_status: OrderStatus; note: string | null; changed_at: string };
type Staff = { id: string; name: string };

const PAY_LABEL: Record<string, string> = { pending: "Aguardando pagamento", under_review: "Aguardando conferência", confirmed: "Pagamento confirmado", rejected: "Pagamento recusado", failed: "Falhou", refunded: "Devolvido / a devolver", expired: "Expirado" };
const KIND_LABEL = { deposit: "Sinal", balance: "Saldo", other: "Outro" };
const dt = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

export function OrderDetail() {
  const { id = "" } = useParams();
  const role = useRole();
  const [o, setO] = useState<Order | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [history, setHistory] = useState<History[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [refundHours, setRefundHours] = useState(24);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [a, b, c, d, e, f] = await Promise.all([
      supabase!.from("orders").select("*, customer:customers(name, whatsapp, email), roster:order_athletes(athlete:athletes(name, jersey_number))").eq("id", id).maybeSingle(),
      supabase!.from("order_items").select("name, detail, amount_cents, parent_id").eq("order_id", id).order("sort"),
      supabase!.from("payments").select("id, kind, amount_cents, status, provider, provider_payment_id, manual_note, confirmed_at, created_at, expires_at, pix_key, pix_txid, proof_path, proof_mime, proof_submitted_at, review_note, reviewed_at").eq("order_id", id).order("created_at"),
      supabase!.from("order_status_history").select("id, to_status, note, changed_at").eq("order_id", id).order("id", { ascending: false }),
      supabase!.from("staff").select("id, name").eq("active", true).order("name"),
      supabase!.from("settings").select("cancel_refund_hours").maybeSingle(),
    ]);
    const err = [a, b, c, d, e].find((x) => x.error)?.error;
    if (err) return setError(friendly(err.message));
    if (!a.data) return setError("Pedido não encontrado.");
    setO(a.data as unknown as Order);
    setItems((b.data ?? []) as Item[]);
    setPayments((c.data ?? []) as Payment[]);
    setHistory((d.data ?? []) as History[]);
    setStaff((e.data ?? []) as Staff[]);
    if (f.data) setRefundHours((f.data as { cancel_refund_hours: number }).cancel_refund_hours);
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function run(label: string, fn: () => PromiseLike<{ error: { message: string } | null; data?: unknown }>, after?: (data: unknown) => void) {
    setBusy(true); setError(null); setMsg(null);
    const { error, data } = await fn();
    setBusy(false);
    if (error) return setError(friendly(error.message));
    setMsg(label);
    after?.(data);
    await load();
  }

  if (error && !o) return <><p className="error" role="alert">{error}</p><Link to="/pedidos">Voltar para pedidos</Link></>;
  if (!o) return <p className="muted">Carregando…</p>;

  const received = payments.filter((p) => p.status === "confirmed").reduce((s, p) => s + p.amount_cents, 0);
  const depositDue = Math.max(0, o.deposit_cents - received);
  const balanceDue = Math.max(0, o.total_cents - received);
  const owner = role === "owner";
  const starts = new Date(`${o.event_date}T${o.start_time.slice(0, 5)}:00-03:00`);
  const refundUntil = new Date(starts.getTime() - refundHours * 3600_000);
  const open = ["requested", "awaiting_deposit", "confirmed"].includes(o.status);
  const customerLink = link ? `${SITE_URL}/pedido/${o.code}?t=${link}` : null;

  return (
    <section>
      <p className="crumb"><Link to="/pedidos">Pedidos</Link> / {o.code}</p>
      <div className="page-head">
        <h1>{o.team}{o.opponent ? ` x ${o.opponent}` : ""}</h1>
        <span className={`status ${o.status === "confirmed" ? "is-pub" : ""}`}>{ORDER_STATUS_LABEL[o.status]}</span>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}

      <div className="detail-grid">
        <div className="card">
          <h2>Jogo</h2>
          <dl className="dl">
            <dt>Horário do jogo</dt><dd>{fmtDay(o.event_date)} às <strong>{o.start_time.slice(0, 5)}</strong> <small className="muted">(horário de Brasília)</small></dd>
            <dt>Período reservado</dt><dd>{reserved(o)}</dd>
            <dt>Jogo</dt><dd>{o.sport}, {o.category} — {o.championship}</dd>
            <dt>Local</dt><dd>{o.venue_name}<br /><span className="muted">{o.address}{o.venue_cep ? ` · CEP ${o.venue_cep.slice(0, 5)}-${o.venue_cep.slice(5)}` : ""}</span></dd>
            <dt>Formato</dt><dd>{o.format === "package" ? `Pacote${o.athletes_count ? `, ${o.athletes_count} atleta(s)` : ""}` : "Avulso"}</dd>
            {o.roster?.length > 0 && <><dt>Atletas</dt><dd><ul className="roster">{o.roster.filter((r) => r.athlete).map((r, i) => <li key={i}>{r.athlete!.name}{r.athlete!.jersey_number ? <> · camisa <strong>{r.athlete!.jersey_number}</strong></> : null}</li>)}</ul></dd></>}
            {o.customer_notes && <><dt>Observações</dt><dd>{o.customer_notes}</dd></>}
          </dl>
        </div>
        <div className="card">
          <h2>Cliente</h2>
          <dl className="dl">
            <dt>Nome</dt><dd>{o.customer?.name}</dd>
            <dt>WhatsApp</dt><dd>{o.customer?.whatsapp && <a href={waLink(o.customer.whatsapp, `Olá, ${o.customer.name.split(" ")[0]}! Aqui é da GK Mídias, sobre o pedido ${o.code}.`)} target="_blank" rel="noopener noreferrer">{o.customer.whatsapp}</a>}</dd>
            {o.customer?.email && <><dt>E-mail</dt><dd>{o.customer.email}</dd></>}
            <dt>Termos</dt><dd>{o.terms_accepted_at ? `Aceitos em ${dt(o.terms_accepted_at)} (versão ${o.terms_version})` : <span className="muted">Pedido anterior ao aceite obrigatório</span>}</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Valores</h2>
          <ul className="lines">
            {items.map((it, i) => <li key={i} className={it.parent_id ? "is-addon" : ""}><span>{it.name}<small className="muted"> {it.detail}</small></span><span>{formatBRL(it.amount_cents)}</span></li>)}
            <li><span>Deslocamento{o.travel_one_way_km != null && <small className="muted"> {String(o.travel_one_way_km).replace(".", ",")} km, {o.travel_one_way_minutes} min (ida)</small>}</span><span>{o.travel_rule === "desativado" ? "não cobrado" : o.travel_status === "pending" ? "a calcular" : o.travel_status === "out_of_area" ? "fora da área" : formatBRL(o.travel_cents)}</span></li>
            {o.discount_cents > 0 && <li><span>Desconto</span><span>− {formatBRL(o.discount_cents)}</span></li>}
            <li className="total"><span>Total</span><span>{formatBRL(o.total_cents)}</span></li>
            <li><span>Sinal (30%)</span><span>{formatBRL(o.deposit_cents)}</span></li>
            <li><span>Recebido</span><span>{formatBRL(received)}</span></li>
          </ul>
        </div>
        <div className="card">
          <h2>Pagamentos</h2>
          {payments.length === 0 ? <p className="muted">Nenhum pagamento registrado.</p> : (
            <ul className="lines">
              {payments.map((p) => (
                <li key={p.id}><span>{KIND_LABEL[p.kind]} · {PAY_LABEL[p.status] ?? p.status}{p.provider === "pix_direto" ? " · Pix direto" : p.provider === "manual" ? " · registrado pela equipe" : ""}
                  <small className="muted"> {p.confirmed_at ? `pago em ${dt(p.confirmed_at)}` : p.status === "under_review" && p.proof_submitted_at ? `comprovante em ${dt(p.proof_submitted_at)}` : p.status === "pending" && p.expires_at ? `vence ${dt(p.expires_at)}` : dt(p.created_at)}{p.provider_payment_id && p.provider !== "manual" ? ` · transação ${p.provider_payment_id}` : ""}{p.pix_key ? ` · chave ${p.pix_key}` : ""}{p.status === "rejected" && p.review_note ? ` — recusado: ${p.review_note}` : ""}{p.manual_note ? ` — ${p.manual_note}` : ""}</small></span><span>{formatBRL(p.amount_cents)}</span></li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* ações, na ordem do fluxo */}
      {o.status === "requested" && <Approve o={o} staff={staff} busy={busy} onApprove={(ids) => run("Data aprovada. Gere o link e avise o cliente para pagar o sinal.", () => supabase!.rpc("approve_order_date", { p_order_id: o.id, p_staff_ids: ids }))} />}

      {payments.filter((p) => p.provider === "pix_direto" && (p.status === "under_review" || p.status === "pending" || p.status === "expired")).map((p) => (
        <ReviewPix key={p.id} p={p} owner={owner} busy={busy}
          onApprove={(tid, note) => run("Pagamento confirmado.", () => supabase!.rpc("review_pix_payment", { p_payment_id: p.id, p_approve: true, p_transaction_id: tid, p_note: note || null }),
            (res) => res === "late_conflict" && setError("Pagamento registrado, mas o horário já foi ocupado por outro jogo: combine outro horário com o cliente ou devolva o valor."))}
          onReject={(note) => run("Pagamento recusado. O cliente vê o motivo na página do pedido.", () => supabase!.rpc("review_pix_payment", { p_payment_id: p.id, p_approve: false, p_transaction_id: null, p_note: note }))} />
      ))}

      {o.status === "awaiting_deposit" && depositDue > 0 && !payments.some((p) => p.status === "under_review") && (
        <ConfirmPix kind="deposit" amount={depositDue} owner={owner} busy={busy}
          onConfirm={(note) => run("Sinal confirmado. A data está garantida.", () => supabase!.rpc("register_manual_payment", { p_order_id: o.id, p_kind: "deposit", p_amount_cents: depositDue, p_note: note }))} />
      )}
      {o.status === "confirmed" && balanceDue > 0 && !payments.some((p) => p.status === "under_review") && (
        <ConfirmPix kind="balance" amount={balanceDue} owner={owner} busy={busy}
          onConfirm={(note) => run("Saldo confirmado.", () => supabase!.rpc("register_manual_payment", { p_order_id: o.id, p_kind: "balance", p_amount_cents: balanceDue, p_note: note }))} />
      )}

      {open && (
        <div className="card action">
          <h2>Link do pedido para o cliente</h2>
          <p className="muted">O cliente vê o Pix, o andamento e o prazo de cancelamento por esse link. Gerar um novo invalida o anterior.</p>
          {customerLink ? (
            <>
              <input readOnly value={customerLink} onFocus={(e) => e.currentTarget.select()} aria-label="Link do pedido" />
              {o.customer?.whatsapp && (
                <a className="btn" href={waLink(o.customer.whatsapp, o.status === "awaiting_deposit"
                  ? `Olá! Sua data foi aprovada pela GK Mídias. Para garantir o jogo, pague o sinal de ${formatBRL(depositDue)} por Pix neste link: ${customerLink}`
                  : `Olá! Este é o link do seu pedido ${o.code} na GK Mídias: ${customerLink}`)} target="_blank" rel="noopener noreferrer">Enviar pelo WhatsApp</a>
              )}
            </>
          ) : (
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => void run("Novo link gerado.", () => supabase!.rpc("reissue_order_link", { p_order_id: o.id }), (t) => setLink(t as string))}>
              Gerar link do pedido
            </button>
          )}
          {!SITE_URL && <small className="muted">Defina VITE_SITE_URL no Studio para o link sair com o endereço completo.</small>}
        </div>
      )}

      {open && (
        <Cancel owner={owner} busy={busy} refundUntil={refundUntil} refundHours={refundHours} paid={received}
          onCancel={(by, reason) => run("Pedido cancelado.", () => supabase!.rpc("cancel_order", { p_order_id: o.id, p_requested_by: by, p_reason: reason }))} />
      )}

      <div className="card">
        <h2>Histórico</h2>
        <ol className="history">
          {history.map((h) => <li key={h.id}><strong>{ORDER_STATUS_LABEL[h.to_status]}</strong> <span className="muted">{dt(h.changed_at)}</span>{h.note && <p>{h.note}</p>}</li>)}
        </ol>
      </div>
    </section>
  );
}

function Approve({ o, staff, busy, onApprove }: { o: Order; staff: Staff[]; busy: boolean; onApprove: (ids: string[]) => void }) {
  const [ids, setIds] = useState<string[]>(staff.length === 1 ? [staff[0].id] : []);
  return (
    <div className="card action">
      <h2>Aprovar a data</h2>
      {o.travel_status === "pending" && <p className="error">O deslocamento ainda não foi calculado. Ajuste o valor antes de aprovar.</p>}
      <fieldset className="checks">
        <legend>Quem vai cobrir o jogo</legend>
        {staff.map((s) => (
          <label key={s.id} className="check">
            <input type="checkbox" checked={ids.includes(s.id)} onChange={(e) => setIds((x) => (e.target.checked ? [...x, s.id] : x.filter((y) => y !== s.id)))} />
            <span>{s.name}</span>
          </label>
        ))}
      </fieldset>
      <div className="actions">
        <button type="button" className="btn" disabled={busy || ids.length === 0} onClick={() => onApprove(ids)}>Aprovar e reservar a data</button>
      </div>
      <small className="muted">A data fica reservada enquanto o cliente paga o sinal, no prazo definido em Configurações.</small>
    </div>
  );
}

/**
 * Conferência do Pix direto. O comprovante abre por um link temporário (o arquivo fica num bucket privado).
 * Confirmar pede o identificador da transação (E2E) que aparece no app do banco: a mesma transferência não
 * confirma dois pagamentos. Recusar pede o motivo, que o cliente vê.
 */
function ReviewPix({ p, owner, busy, onApprove, onReject }: { p: Payment; owner: boolean; busy: boolean; onApprove: (tid: string, note: string) => void; onReject: (note: string) => void }) {
  const [tid, setTid] = useState("");
  const [note, setNote] = useState("");
  const [why, setWhy] = useState("");
  const [open, setOpen] = useState(p.status === "under_review");
  const [proofErr, setProofErr] = useState<string | null>(null);
  const label = p.kind === "deposit" ? "sinal" : "saldo";
  async function view() {
    setProofErr(null);
    // A aba abre já no clique (Safari/iPhone bloqueiam abas abertas depois de um await)
    const tab = window.open("", "_blank");
    const { data, error } = await supabase!.storage.from("comprovantes").createSignedUrl(p.proof_path!, 300);
    if (error || !data) {
      tab?.close();
      return setProofErr("Não foi possível abrir o comprovante agora.");
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = data.signedUrl;
    } else window.open(data.signedUrl, "_blank", "noopener");
  }
  return (
    <div className="card action">
      <h2>{p.status === "under_review" ? `Conferir o Pix do ${label}: ${formatBRL(p.amount_cents)}` : `Pix do ${label} gerado: ${formatBRL(p.amount_cents)}`}</h2>
      {p.status === "under_review" ? (
        <p className="muted">O cliente informou o pagamento e enviou o comprovante{p.proof_submitted_at ? ` em ${dt(p.proof_submitted_at)}` : ""}. Confira no aplicativo do banco se o Pix de {formatBRL(p.amount_cents)} entrou na chave {p.pix_key}{p.pix_txid ? ` (código ${p.pix_txid})` : ""}.</p>
      ) : (
        <p className="muted">O cliente ainda não enviou comprovante. Se o Pix já apareceu no banco (ou o cliente mandou o comprovante pelo WhatsApp), confirme aqui.</p>
      )}
      {p.proof_path && <div className="actions"><button type="button" className="btn-quiet" onClick={() => void view()}>Ver comprovante ({p.proof_mime === "application/pdf" ? "PDF" : "imagem"})</button></div>}
      {proofErr && <p className="error" role="alert">{proofErr}</p>}
      {!owner ? <p className="muted">Só o responsável confirma ou recusa pagamentos.</p> : !open ? (
        <div className="actions"><button type="button" className="btn-quiet" onClick={() => setOpen(true)}>Já recebi este Pix</button></div>
      ) : (
        <>
          <label>Identificador da transação (aparece no comprovante e no app do banco)
            <input value={tid} onChange={(e) => setTid(e.target.value)} placeholder="E12345678202612041530abcdef123456" autoComplete="off" spellCheck={false} />
          </label>
          <label>Observação (opcional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Conferido no app do banco" /></label>
          <div className="actions"><button type="button" className="btn" disabled={busy || tid.trim().length < 6} onClick={() => onApprove(tid.trim(), note.trim())}>Confirmar pagamento recebido</button></div>
          {p.status === "under_review" && (
            <>
              <label>Motivo da recusa (o cliente vê este texto)<input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Não encontrei o Pix no extrato" /></label>
              <div className="actions"><button type="button" className="btn-danger" disabled={busy || why.trim().length < 5} onClick={() => onReject(why.trim())}>Recusar pagamento</button></div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function ConfirmPix({ kind, amount, owner, busy, onConfirm }: { kind: "deposit" | "balance"; amount: number; owner: boolean; busy: boolean; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState(`Pix conferido no extrato em ${new Date().toLocaleDateString("pt-BR")}`);
  const label = kind === "deposit" ? "sinal" : "saldo";
  return (
    <div className="card action">
      <h2>Confirmar {label} recebido: {formatBRL(amount)}</h2>
      {!owner ? <p className="muted">Só o responsável confirma pagamentos.</p> : (
        <>
          <p className="muted">Confira no extrato do banco se o Pix de {formatBRL(amount)} entrou. O código do pedido aparece na descrição do Pix.</p>
          <label>Como foi conferido<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="actions"><button type="button" className="btn" disabled={busy || note.trim().length < 5} onClick={() => onConfirm(note.trim())}>Confirmar {label} recebido</button></div>
        </>
      )}
    </div>
  );
}

function Cancel({ owner, busy, refundUntil, refundHours, paid, onCancel }: {
  owner: boolean; busy: boolean; refundUntil: Date; refundHours: number; paid: number; onCancel: (by: "customer" | "gk", reason: string) => void;
}) {
  const [openForm, setOpenForm] = useState(false);
  const [by, setBy] = useState<"customer" | "gk">("customer");
  const [reason, setReason] = useState("");
  const inTime = Date.now() <= refundUntil.getTime();
  const refund = by === "gk" || inTime;
  if (!owner) return null;
  if (!openForm) return <div className="actions"><button type="button" className="btn-danger" onClick={() => setOpenForm(true)}>Cancelar pedido</button></div>;
  return (
    <div className="card action">
      <h2>Cancelar pedido</h2>
      <fieldset className="checks">
        <legend>Quem pediu o cancelamento</legend>
        <label className="check"><input type="radio" name="by" checked={by === "customer"} onChange={() => setBy("customer")} /><span>O cliente</span></label>
        <label className="check"><input type="radio" name="by" checked={by === "gk"} onChange={() => setBy("gk")} /><span>A GK</span></label>
      </fieldset>
      <label>Motivo<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: cliente desistiu do jogo" /></label>
      <p className={refund ? "ok" : "error"}>
        {paid === 0 ? "Nenhum pagamento recebido: nada a devolver."
          : refund ? `Devolver ${formatBRL(paid)} por Pix em até 7 dias${by === "customer" ? ` (pedido feito antes de ${dt(refundUntil.toISOString())}, ${refundHours} h antes do jogo)` : " (cancelamento pela GK)"}.`
          : `Fora do prazo de ${refundHours} h: o sinal de ${formatBRL(paid)} fica com a GK.`}
      </p>
      <div className="actions">
        <button type="button" className="btn" disabled={busy || reason.trim().length < 5} onClick={() => onCancel(by, reason.trim())}>Confirmar cancelamento</button>
        <button type="button" className="btn-quiet" onClick={() => setOpenForm(false)}>Voltar</button>
      </div>
    </div>
  );
}

/** Jogo + partidas (+ deslocamento de ida e volta), no relógio de São Paulo — o mesmo período que vai para a agenda. */
function reserved(o: { start_time: string; duration_minutes: number; travel_one_way_minutes: number | null }): string {
  const [h, m] = o.start_time.split(":").map(Number);
  const start = h * 60 + m;
  const t = o.travel_one_way_minutes ?? 0;
  const f = (x: number) => `${String(Math.floor((((x % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(((x % 60) + 60) % 60).padStart(2, "0")}`;
  const dur = o.duration_minutes % 60 ? `${Math.floor(o.duration_minutes / 60)} h ${o.duration_minutes % 60} min` : `${o.duration_minutes / 60} h`;
  return `${f(start - t)} às ${f(start + o.duration_minutes + t)} (cobertura de ${dur}${t ? `, mais ${t} min de deslocamento em cada sentido` : ""})`;
}
