import { useEffect, useRef, useState } from "react";
import { consentSchema, RELATIONSHIPS } from "@gk/core";
import { getActiveTerm, signConsent } from "../lib/api";
import "./Agendar.css";
import "./Autorizacao.css";

const REL_LABEL: Record<(typeof RELATIONSHIPS)[number], string> = {
  mae: "Mãe",
  pai: "Pai",
  avo: "Avô / Avó",
  tutor_legal: "Tutor legal",
  outro_responsavel: "Outro responsável legal",
};

interface Athlete { name: string; birthDate: string; team: string; jerseyNumber: string }
const emptyAthlete: Athlete = { name: "", birthDate: "", team: "", jerseyNumber: "" };

/** Renderização mínima do markdown do termo (negrito, citações e parágrafos), sem HTML injetado. */
function TermBody({ md }: { md: string }) {
  return (
    <>
      {md.split(/\n{2,}/).map((block, i) => {
        const quote = block.startsWith(">");
        const text = block.replace(/^>\s?/gm, "");
        const parts = text.split(/(\*\*[^*]+\*\*)/g).map((p, j) => (p.startsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : p));
        return quote ? <blockquote key={i}>{parts}</blockquote> : <p key={i}>{parts}</p>;
      })}
    </>
  );
}

export function Autorizacao() {
  const [term, setTerm] = useState<{ id: string; version: string; title: string; body_markdown: string } | null | undefined>(undefined);
  const [termError, setTermError] = useState<string | null>(null);
  const [guardian, setGuardian] = useState({ name: "", cpf: "", relationship: "" as string, email: "", whatsapp: "" });
  const [athletes, setAthletes] = useState<Athlete[]>([{ ...emptyAthlete }]);
  const [readAll, setReadAll] = useState(false);
  const [operational, setOperational] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const termBox = useRef<HTMLDivElement>(null);

  const load = () => {
    setTermError(null);
    void getActiveTerm().then((r) => (r.ok ? setTerm(r.data) : (setTermError(r.error), setTerm(null))));
  };
  useEffect(load, []);

  const onScrollTerm = () => {
    const el = termBox.current;
    if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 8) setReadAll(true);
  };
  useEffect(() => {
    // termo curto que cabe sem rolagem conta como lido
    const el = termBox.current;
    if (el && el.scrollHeight <= el.clientHeight + 8) setReadAll(true);
  }, [term]);

  const submit = async () => {
    if (!term) return;
    const parsed = consentSchema.safeParse({
      guardian,
      athletes: athletes.map((a) => ({ name: a.name, birthDate: a.birthDate || undefined, team: a.team || undefined, jerseyNumber: a.jerseyNumber || undefined })),
      termVersionId: term.id,
      operationalConsent: operational,
      marketingConsent: marketing,
    });
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const issue of parsed.error.issues) e[issue.path.join(".")] ??= issue.message;
      setErrors(e);
      return;
    }
    setErrors({});
    setSending(true);
    const r = await signConsent(parsed.data);
    setSending(false);
    if (r.ok) setReceipt(r.data);
    else setSubmitError(r.error);
  };

  if (receipt) {
    const signed = new Date(String(receipt.signedAt));
    return (
      <div className="book wrap">
        <section className="receipt" aria-labelledby="rc-title">
          <h1 id="rc-title">Autorização registrada</h1>
          <p className="lead">Guarde o protocolo: ele identifica esta autorização no sistema da GK.</p>
          <dl className="review-list">
            <div><dt>Protocolo</dt><dd className="score code">{String(receipt.protocol)}</dd></div>
            <div><dt>Data e hora</dt><dd>{signed.toLocaleString("pt-BR")}</dd></div>
            <div><dt>Responsável</dt><dd>{String(receipt.guardianName)} · CPF {String(receipt.cpfMasked)}</dd></div>
            <div><dt>Atleta(s)</dt><dd>{(receipt.athletes as string[]).join(", ")}</dd></div>
            <div><dt>Registro e entrega</dt><dd>Autorizado</dd></div>
            <div><dt>Divulgação institucional</dt><dd>{receipt.marketingConsent ? "Autorizada" : "Não autorizada"}</dd></div>
            <div><dt>Versão do termo</dt><dd>{String(receipt.termVersion)}</dd></div>
          </dl>
          <div className="hero-ctas no-print">
            <button className="btn btn-primary" onClick={() => window.print()}>Salvar ou imprimir comprovante</button>
            <button className="btn btn-ghost" onClick={() => location.reload()}>Assinar para outra família</button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="book wrap">
      <header className="book-head">
        <h1>Autorização de imagem</h1>
        <p className="lead">Para o responsável por atletas menores de idade. Leva cerca de um minuto.</p>
      </header>

      {term === undefined ? null : !term ? (
        <p className="notice">
          {termError ? "Não foi possível carregar o termo agora." : "O termo de autorização ainda não foi publicado pela GK."}{" "}
          {termError && <button className="linkish" onClick={load}>Tentar de novo</button>}
        </p>
      ) : (
        <div className="consent">
          <fieldset className="consent-block">
            <legend>Responsável pelo atleta</legend>
            <div className="grid-2">
              <Field label="Nome completo" error={errors["guardian.name"]}>
                <input className="input" value={guardian.name} onChange={(e) => setGuardian({ ...guardian, name: e.target.value })} autoComplete="name" aria-invalid={!!errors["guardian.name"]} />
              </Field>
              <Field label="CPF" error={errors["guardian.cpf"]}>
                <input className="input" inputMode="numeric" value={guardian.cpf} onChange={(e) => setGuardian({ ...guardian, cpf: e.target.value })} placeholder="000.000.000-00" aria-invalid={!!errors["guardian.cpf"]} />
              </Field>
              <Field label="Parentesco" error={errors["guardian.relationship"]}>
                <select className="select" value={guardian.relationship} onChange={(e) => setGuardian({ ...guardian, relationship: e.target.value })} aria-invalid={!!errors["guardian.relationship"]}>
                  <option value="">Escolha</option>
                  {RELATIONSHIPS.map((r) => <option key={r} value={r}>{REL_LABEL[r]}</option>)}
                </select>
              </Field>
              <Field label="E-mail" error={errors["guardian.email"]}>
                <input className="input" type="email" value={guardian.email} onChange={(e) => setGuardian({ ...guardian, email: e.target.value })} autoComplete="email" aria-invalid={!!errors["guardian.email"]} />
              </Field>
              <Field label="WhatsApp com DDD" error={errors["guardian.whatsapp"]}>
                <input className="input" inputMode="tel" value={guardian.whatsapp} onChange={(e) => setGuardian({ ...guardian, whatsapp: e.target.value })} autoComplete="tel" aria-invalid={!!errors["guardian.whatsapp"]} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="consent-block">
            <legend>Atleta{athletes.length > 1 ? "s" : ""}</legend>
            {athletes.map((a, i) => (
              <div key={i} className="athlete">
                <div className="athlete-head">
                  <span className="score">Atleta {i + 1}</span>
                  {athletes.length > 1 && (
                    <button className="linkish" onClick={() => setAthletes((list) => list.filter((_, j) => j !== i))}>Remover</button>
                  )}
                </div>
                <div className="grid-2">
                  <Field label="Nome do atleta" error={errors[`athletes.${i}.name`]}>
                    <input className="input" value={a.name} onChange={(e) => setAthletes((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-invalid={!!errors[`athletes.${i}.name`]} />
                  </Field>
                  <Field label="Data de nascimento (opcional)">
                    <input className="input" type="date" value={a.birthDate} onChange={(e) => setAthletes((l) => l.map((x, j) => (j === i ? { ...x, birthDate: e.target.value } : x)))} />
                  </Field>
                  <Field label="Time (opcional)">
                    <input className="input" value={a.team} onChange={(e) => setAthletes((l) => l.map((x, j) => (j === i ? { ...x, team: e.target.value } : x)))} />
                  </Field>
                  <Field label="Número da camisa (opcional)">
                    <input className="input" inputMode="numeric" maxLength={4} value={a.jerseyNumber} onChange={(e) => setAthletes((l) => l.map((x, j) => (j === i ? { ...x, jerseyNumber: e.target.value } : x)))} />
                  </Field>
                </div>
              </div>
            ))}
            {athletes.length < 10 && (
              <button className="btn btn-ghost" onClick={() => setAthletes((l) => [...l, { ...emptyAthlete }])}>Adicionar outro atleta</button>
            )}
            {errors.athletes && <p className="error">{errors.athletes}</p>}
          </fieldset>

          <fieldset className="consent-block">
            <legend>Termo e autorização</legend>
            <p className="hint">{readAll ? "Termo lido." : "Role a caixa até o fim para ler o termo completo."}</p>
            <div className="term" ref={termBox} onScroll={onScrollTerm} tabIndex={0} aria-label={term.title}>
              <h2>{term.title}</h2>
              <TermBody md={term.body_markdown} />
            </div>
            <label className={`check ${!readAll ? "is-locked" : ""}`}>
              <input type="checkbox" checked={operational} disabled={!readAll} onChange={(e) => setOperational(e.target.checked)} />
              <span>
                <strong>Obrigatório.</strong> Li e concordo com o termo e autorizo o registro fotográfico, a edição e a disponibilização das imagens do(s) atleta(s) no álbum do evento.
              </span>
            </label>
            {errors.operationalConsent && <p className="error">{errors.operationalConsent}</p>}
            <label className="check">
              <input type="checkbox" checked={marketing} disabled={!readAll} onChange={(e) => setMarketing(e.target.checked)} />
              <span>
                <strong>Opcional.</strong> Autorizo também o uso das imagens na divulgação da GK Mídias (redes sociais, site e portfólio). Recusar não impede a entrega das fotos.
              </span>
            </label>
          </fieldset>

          {submitError && <p className="error" role="alert">{submitError}</p>}
          <div className="book-nav">
            <button className="btn btn-primary" onClick={() => void submit()} disabled={sending || !operational}>
              {sending ? "Registrando…" : "Assinar e enviar"}
            </button>
          </div>
          <p className="hint">Seus dados ficam protegidos e são usados somente para este registro.</p>
        </div>
      )}
    </div>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label>
        {label}
        {children}
      </label>
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}
