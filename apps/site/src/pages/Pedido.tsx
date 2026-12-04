import qrcode from "qrcode-generator";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { formatBRL, ORDER_STATUS_LABEL, PRODUCTION_STAGE_LABEL, PRODUCTION_STAGES, waLink, type OrderStatus, type ProductionStage } from "@gk/core";
import { getOrder, getPaymentInfo, preparePix, sendPaymentProof, type PaymentInfo, type PixPayment } from "../lib/api";
import { useSettings } from "../components/Layout";
import "./Agendar.css";
import "./Pedido.css";

interface Payment {
  kind: "deposit" | "balance" | "other";
  amount: number;
  /** pending = aguardando pagamento; under_review = aguardando conferência; confirmed; rejected; expired */
  status: string;
  provider: string;
  pixCopyPaste: string | null;
  receiverName: string | null;
  proofSent: boolean;
  reviewNote: string | null;
  expiresAt: string | null;
  confirmedAt: string | null;
}
interface Order {
  code: string;
  status: OrderStatus;
  format: "package" | "single";
  eventDate: string;
  startTime: string;
  sport: string;
  category: string;
  team: string;
  opponent: string | null;
  championship: string;
  venueName: string;
  athletes: number | null;
  total: number;
  deposit: number;
  balance: number;
  travel: number;
  travelStatus: string;
  travelRule: string | null;
  pixAuto: boolean;
  pixReady: boolean;
  holdUntil: string | null;
  received: number;
  stage: ProductionStage | null;
  banlekAlbumUrl: string | null;
  items: { name: string; detail: string; amount: number; isAddon: boolean }[];
  payments: Payment[];
  links: { label: string; url: string }[];
}

export function Pedido() {
  const { code = "" } = useParams();
  const [sp] = useSearchParams();
  const token = sp.get("t") ?? "";
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pay, setPay] = useState<PaymentInfo | null>(null);
  const settings = useSettings();

  const load = () => {
    void getOrder(code, token).then((r) => (r.ok ? setOrder(r.data as unknown as Order) : setError(r.error)));
    void getPaymentInfo(code, token).then((r) => r.ok && setPay(r.data));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [code, token]);

  // atualiza sozinho enquanto há Pix aberto ou comprovante em conferência (a GK confirma pelo Studio)
  useEffect(() => {
    if (!order || (order.status !== "awaiting_deposit" && !order.payments.some((p) => p.status === "pending" || p.status === "under_review"))) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  if (error) return <div className="book wrap"><h1>Pedido não encontrado</h1><p className="lead">Confira o link recebido. Se o problema continuar, fale com a GK pelo WhatsApp.</p></div>;
  if (!order) return <div className="book wrap" aria-busy="true" />;

  // Pix direto na chave da GK: o cliente paga, envia o comprovante e a GK confirma no Studio
  const lastDeposit = [...order.payments].reverse().find((p) => p.kind === "deposit");
  const canRetry = order.status === "requested" && order.pixAuto && order.pixReady && order.travelStatus === "ok"
    && (lastDeposit?.status === "expired" || lastDeposit?.status === "rejected");
  const payVersion = order.payments.map((p) => p.status).join(",");
  const outstanding = Math.max(0, order.total - order.received);
  const stageIdx = order.stage ? PRODUCTION_STAGES.indexOf(order.stage) : -1;

  return (
    <div className="book wrap order">
      <header className="book-head">
        <p className="score order-code">{order.code}</p>
        <h1>{ORDER_STATUS_LABEL[order.status]}</h1>
        <p className="lead">
          {order.team}{order.opponent && ` x ${order.opponent}`} — {order.eventDate.split("-").reverse().join("/")} às {order.startTime}, {order.venueName}
        </p>
      </header>

      <div className="book-body">
        <div className="stack">
          {pay?.due && (order.pixReady
            ? <DirectPix key={`${pay.due.kind}-${pay.due.amount}`} code={order.code} token={token} due={pay.due} version={payVersion} whatsapp={settings?.whatsapp ?? null} onChange={load} />
            : <section className="pay"><h2>Pague o {pay.due.kind === "deposit" ? "sinal" : "saldo"} por Pix: {formatBRL(pay.due.amount)}</h2><p className="notice">A GK envia os dados do Pix pelo WhatsApp.</p></section>)}

          {canRetry && <RetryPix code={order.code} token={token} onChange={load} />}

          {order.status === "requested" && !canRetry && (
            <p className="notice">
              {order.pixAuto && order.travelStatus === "pending"
                ? "A GK está conferindo o deslocamento. Quando o valor for fechado, o Pix do sinal aparece aqui e você recebe o aviso pelo WhatsApp."
                : "A GK está conferindo a agenda. Quando a data for aprovada, o Pix do sinal aparece aqui e você recebe o aviso pelo WhatsApp."}
            </p>
          )}

          {stageIdx >= 0 && (
            <section aria-labelledby="prod-title">
              <h2 id="prod-title" className="sub">Produção</h2>
              <ol className="track">
                {PRODUCTION_STAGES.map((s, i) => (
                  <li key={s} className={i < stageIdx ? "is-done" : i === stageIdx ? "is-current" : ""}>{PRODUCTION_STAGE_LABEL[s]}</li>
                ))}
              </ol>
            </section>
          )}

          {(order.links.length > 0 || order.banlekAlbumUrl) && (
            <section aria-labelledby="mat-title">
              <h2 id="mat-title" className="sub">Seu material</h2>
              <ul className="links">
                {order.links.map((l) => <li key={l.url}><a className="btn btn-ghost" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a></li>)}
                {order.banlekAlbumUrl && <li><a className="btn btn-ghost" href={order.banlekAlbumUrl} target="_blank" rel="noopener noreferrer">Álbum na Banlek</a></li>}
              </ul>
            </section>
          )}
        </div>

        <aside className="quote">
          <h2>Valores</h2>
          <ul className="quote-lines">
            {order.items.map((it, i) => (
              <li key={i} className={it.isAddon ? "is-addon" : ""}>
                <span>{it.name}<small>{it.detail}</small></span>
                <span className="score">{formatBRL(it.amount)}</span>
              </li>
            ))}
            {order.travelRule !== "desativado" && (
              <li><span>Deslocamento</span><span className="score">{order.travelStatus === "pending" ? "a calcular" : formatBRL(order.travel)}</span></li>
            )}
          </ul>
          <div className="quote-total"><span>Total</span><strong className="score">{formatBRL(order.total)}</strong></div>
          <div className="quote-split">
            <div><span>Pago</span><strong className="score">{formatBRL(order.received)}</strong></div>
            <div><span>Em aberto</span><strong className="score">{formatBRL(outstanding)}</strong></div>
          </div>
          {pay && order.status !== "cancelled" && order.status !== "declined" && order.status !== "completed" && (
            <div className="policy">
              <p>
                <strong>Cancelamento:</strong> pedindo até <time dateTime={pay.refundUntil}>{fmtDateTime(pay.refundUntil)}</time> ({pay.refundHours} horas antes do jogo), o sinal é devolvido.
                Depois disso, o sinal fica com a GK. <Link to="/pagamentos">Regras completas</Link>
              </p>
              {pay.cancellable && settings?.whatsapp && (
                <a className="btn btn-ghost" href={waLink(settings.whatsapp, `Olá! Quero cancelar o pedido ${order.code}.`)} target="_blank" rel="noopener noreferrer">
                  Pedir cancelamento
                </a>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Contagem regressiva até o Pix vencer (atualiza a cada segundo). */
function useRemaining(until: string | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  return until ? Math.max(0, new Date(until).getTime() - now) : 0;
}
const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/**
 * Pix direto na chave da GK (o dinheiro cai na conta dona da chave, sem intermediário). O código vem do servidor,
 * com o valor gravado no pedido. Depois de pagar, o cliente envia o comprovante e a GK confirma no Studio:
 * o comprovante sozinho não confirma nada.
 */
function DirectPix({ code, token, due, version, whatsapp, onChange }: { code: string; token: string; due: NonNullable<PaymentInfo["due"]>; version: string; whatsapp: string | null; onChange: () => void }) {
  const [pix, setPix] = useState<PixPayment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const label = due.kind === "deposit" ? "sinal" : "saldo";

  async function fetchPix() {
    setBusy(true);
    const r = await preparePix(code, token);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    setPix(r.data);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void fetchPix(); }, [version]);

  const left = useRemaining(pix?.status === "pending" && due.kind === "deposit" ? pix.expiresAt : null);
  const expired = pix?.status === "pending" && due.kind === "deposit" && !!pix.expiresAt && left === 0;
  const proofMsg = `Olá! Paguei o ${label} do pedido ${code} (${formatBRL(due.amount)}).`;

  async function send() {
    if (!file) return setSendError("Escolha a foto ou o PDF do comprovante.");
    if (file.size > 5 * 1024 * 1024) return setSendError("O comprovante precisa ter até 5 MB.");
    setBusy(true);
    setSendError(null);
    const r = await sendPaymentProof(code, token, file);
    setBusy(false);
    if (!r.ok) return setSendError(r.error);
    setProofOpen(false);
    setFile(null);
    onChange();
    void fetchPix();
  }

  if (pix?.status === "under_review") {
    return (
      <section className="pay" aria-labelledby="pix-title">
        <h2 id="pix-title">Comprovante do {label} enviado: {formatBRL(pix.amount)}</h2>
        <p className="pay-state">Aguardando conferência</p>
        <p className="hint">A GK confere o pagamento no aplicativo do banco e confirma aqui. Seu horário continua guardado enquanto isso.</p>
      </section>
    );
  }

  return (
    <section className="pay" aria-labelledby="pix-title" aria-busy={busy}>
      <h2 id="pix-title">Pague o {label} por Pix: {formatBRL(due.amount)}</h2>
      {due.kind === "deposit" ? (
        <p className="hint">
          O sinal de 30% garante a sua data
          {pix?.expiresAt && !expired ? <>. Pague até <time dateTime={pix.expiresAt}>{fmtDateTime(pix.expiresAt)}</time> <span className="score pay-left" aria-label={`faltam ${mmss(left)}`}>{mmss(left)}</span></> : ""}.
          {" "}O restante é pago no dia do jogo.
        </p>
      ) : (
        <p className="hint">O saldo é pago no dia do jogo, pelo mesmo Pix.</p>
      )}
      {pix?.rejectedNote && <p className="notice" role="alert">O comprovante anterior não foi aceito: {pix.rejectedNote}. Pague pelo Pix abaixo ou envie o comprovante certo.</p>}
      {busy && !pix && <p className="hint">Gerando o Pix…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {expired && <p className="notice">O prazo deste Pix acabou e o horário pode ter sido liberado. Se você já pagou, envie o comprovante; se não, gere outro Pix.</p>}
      {pix?.pixCopyPaste && !expired && (
        <>
          <PixQR payload={pix.pixCopyPaste} label={`QR Code Pix de ${formatBRL(pix.amount)} para ${pix.receiverName ?? "a GK Mídias"}`} />
          <div className="pay-copy">
            <input className="input" readOnly value={pix.pixCopyPaste} aria-label="Pix copia e cola" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn btn-primary" type="button" onClick={() => void navigator.clipboard.writeText(pix.pixCopyPaste!).then(() => setCopied(true))}>
              {copied ? "Código copiado" : "Copiar código Pix"}
            </button>
          </div>
          <p className="hint">
            No app do banco, leia o QR Code ou escolha <strong>Pix copia e cola</strong> e cole o código. O pagamento vai direto para <strong>{pix.receiverName}</strong>, com o valor e o código do pedido já preenchidos.
          </p>
        </>
      )}
      {pix && (
        <div className="actions">
          {expired && <button className="btn btn-primary" type="button" disabled={busy} onClick={() => { setPix(null); void fetchPix().then(onChange); }}>Gerar novo Pix</button>}
          {!proofOpen && <button className={`btn ${expired ? "btn-ghost" : "btn-primary"}`} type="button" onClick={() => setProofOpen(true)}>Já realizei o pagamento</button>}
          {whatsapp && <a className="btn btn-ghost" href={waLink(whatsapp, proofMsg)} target="_blank" rel="noopener noreferrer">Falar com a GK no WhatsApp</a>}
        </div>
      )}
      {proofOpen && (
        <div className="pay-proof">
          <label className="field">
            <span>Comprovante do Pix (foto ou PDF, até 5 MB)</span>
            <input className="input" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { setSendError(null); setFile(e.target.files?.[0] ?? null); }} />
          </label>
          {sendError && <p className="error" role="alert">{sendError}</p>}
          <div className="actions">
            <button className="btn btn-primary" type="button" disabled={busy || !file} onClick={() => void send()}>{busy ? "Enviando…" : "Enviar comprovante"}</button>
            <button className="btn btn-ghost" type="button" onClick={() => { setProofOpen(false); setFile(null); }}>Cancelar</button>
          </div>
          <p className="hint">A GK confere o pagamento no banco antes de confirmar.</p>
        </div>
      )}
    </section>
  );
}

/** Prazo do sinal venceu sem pagamento: o cliente pode tentar de novo se o horário continuar livre. */
function RetryPix({ code, token, onChange }: { code: string; token: string; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="pay" aria-labelledby="retry-title">
      <h2 id="retry-title">O prazo do Pix acabou</h2>
      <p>O horário foi liberado porque o sinal não foi pago a tempo. Se ele ainda estiver livre, gere um novo Pix para guardar a data de novo.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn btn-primary" type="button" disabled={busy} onClick={async () => {
          setBusy(true); setError(null);
          const r = await preparePix(code, token);
          setBusy(false);
          if (!r.ok) return setError(r.error);
          onChange();
        }}>{busy ? "Gerando…" : "Gerar novo Pix"}</button>
      </div>
    </section>
  );
}

/** QR Code do Pix desenhado em SVG a partir do mesmo código copia e cola (nível de correção M). */
function PixQR({ payload, label }: { payload: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(payload, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return (
    <figure className="pay-qr">
      <svg viewBox={`0 0 ${n + 8} ${n + 8}`} role="img" aria-label={label} shapeRendering="crispEdges">
        <rect width={n + 8} height={n + 8} fill="#fff" />
        <path d={d} fill="#07172f" />
      </svg>
    </figure>
  );
}
