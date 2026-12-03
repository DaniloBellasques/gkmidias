import qrcode from "qrcode-generator";
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { formatBRL, ORDER_STATUS_LABEL, pixPayload, PRODUCTION_STAGE_LABEL, PRODUCTION_STAGES, waLink, type OrderStatus, type ProductionStage } from "@gk/core";
import { getOrder, getPaymentInfo, type PaymentInfo } from "../lib/api";
import { useSettings } from "../components/Layout";
import "./Agendar.css";
import "./Pedido.css";

interface Payment {
  kind: "deposit" | "balance" | "other";
  amount: number;
  status: string;
  pixCopyPaste: string | null;
  pixQrBase64: string | null;
  checkoutUrl: string | null;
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
  const [copied, setCopied] = useState(false);
  const [pay, setPay] = useState<PaymentInfo | null>(null);
  const settings = useSettings();

  const load = () => {
    void getOrder(code, token).then((r) => (r.ok ? setOrder(r.data as unknown as Order) : setError(r.error)));
    void getPaymentInfo(code, token).then((r) => r.ok && setPay(r.data));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [code, token]);

  // atualiza sozinho enquanto há pagamento pendente (o webhook confirma em segundos)
  useEffect(() => {
    if (!order?.payments.some((p) => p.status === "pending")) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  if (error) return <div className="book wrap"><h1>Pedido não encontrado</h1><p className="lead">Confira o link recebido. Se o problema continuar, fale com a GK pelo WhatsApp.</p></div>;
  if (!order) return <div className="book wrap" aria-busy="true" />;

  const pending = order.payments.find((p) => p.status === "pending");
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
          {pending && (
            <section className="pay" aria-labelledby="pay-title">
              <h2 id="pay-title">Pague o {pending.kind === "deposit" ? "sinal" : "saldo"}: {formatBRL(pending.amount)}</h2>
              {pending.pixQrBase64 && <img className="pay-qr" src={`data:image/png;base64,${pending.pixQrBase64}`} alt="QR Code Pix" width="220" height="220" />}
              {pending.pixCopyPaste && (
                <div className="pay-copy">
                  <input className="input" readOnly value={pending.pixCopyPaste} aria-label="Pix copia e cola" onFocus={(e) => e.currentTarget.select()} />
                  <button className="btn btn-primary" onClick={() => void navigator.clipboard.writeText(pending.pixCopyPaste!).then(() => setCopied(true))}>
                    {copied ? "Código copiado" : "Copiar código Pix"}
                  </button>
                </div>
              )}
              {pending.expiresAt && <p className="hint">Válido até {new Date(pending.expiresAt).toLocaleString("pt-BR")}. A confirmação aparece aqui automaticamente.</p>}
            </section>
          )}

          {!pending && pay?.due && <PixBox code={order.code} due={pay.due} whatsapp={settings?.whatsapp ?? null} />}

          {order.status === "requested" && <p className="notice">A GK está conferindo a agenda. Quando a data for aprovada, o Pix do sinal aparece aqui e você recebe o aviso pelo WhatsApp.</p>}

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
            <li><span>Deslocamento</span><span className="score">{order.travelStatus === "pending" ? "a calcular" : formatBRL(order.travel)}</span></li>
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

const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/** Pix direto na chave da GK (copia e cola com valor e código do pedido). A GK confirma pelo extrato. */
function PixBox({ code, due, whatsapp }: { code: string; due: NonNullable<PaymentInfo["due"]>; whatsapp: string | null }) {
  const [copied, setCopied] = useState(false);
  const label = due.kind === "deposit" ? "sinal" : "saldo";
  let payload: string | null = null;
  try {
    payload = due.pix ? pixPayload({ ...due.pix, amountCents: due.amount }) : null;
  } catch {
    payload = null;
  }
  const proof = `Olá! Paguei o ${label} do pedido ${code} (${formatBRL(due.amount)}). Segue o comprovante.`;
  return (
    <section className="pay" aria-labelledby="pix-title">
      <h2 id="pix-title">Pague o {label} por Pix: {formatBRL(due.amount)}</h2>
      {due.kind === "deposit" ? (
        <p className="hint">
          O sinal de 30% garante a sua data{due.deadline ? <>. Pague até <time dateTime={due.deadline}>{fmtDateTime(due.deadline)}</time>; depois disso a reserva é liberada</> : ""}.
          O restante é pago no dia do jogo.
        </p>
      ) : (
        <p className="hint">O saldo é pago no dia do jogo, pelo mesmo Pix.</p>
      )}
      {payload && due.pix ? (
        <>
          <PixQR payload={payload} label={`QR Code Pix de ${formatBRL(due.amount)} para ${due.pix.name}`} />
          <div className="pay-copy">
            <input className="input" readOnly value={payload} aria-label="Pix copia e cola" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn btn-primary" onClick={() => void navigator.clipboard.writeText(payload!).then(() => setCopied(true))}>
              {copied ? "Código copiado" : "Copiar código Pix"}
            </button>
          </div>
          <p className="hint">
            No app do banco, leia o QR Code ou escolha <strong>Pix copia e cola</strong> e cole o código. O pagamento vai direto para <strong>{due.pix.name}</strong>, com o valor e o código do pedido já preenchidos.
          </p>
        </>
      ) : (
        <p className="notice">A GK envia os dados do Pix pelo WhatsApp.</p>
      )}
      {whatsapp && (
        <a className="btn btn-ghost" href={waLink(whatsapp, proof)} target="_blank" rel="noopener noreferrer">
          Enviar comprovante no WhatsApp
        </a>
      )}
      <p className="hint">A confirmação aparece aqui depois que a GK conferir o pagamento.</p>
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
