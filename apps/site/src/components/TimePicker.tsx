import { useEffect, useId, useRef, useState } from "react";
import "./TimePicker.css";

/**
 * Horário do jogo (24 h), no lugar do seletor nativo do navegador.
 * Três jeitos de preencher: digitar HH:MM (com máscara e teclado numérico no celular),
 * ajustar horas e minutos no painel (botões, setas do teclado) ou tocar num atalho.
 * Nada é preenchido sozinho: o campo começa vazio até o cliente escolher.
 */
const QUICK = ["08:00", "10:00", "14:00", "16:00", "18:00", "19:00", "19:30", "20:00"];
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const pad = (n: number) => String(n).padStart(2, "0");
const wrap = (n: number, m: number) => ((n % m) + m) % m;

/** Máscara: só dígitos, dois-pontos automático depois da hora. */
export function maskTime(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}

type Props = {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
};

export function TimePicker({ label, value, onChange, error, hint }: Props) {
  const id = useId();
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<{ h: number; m: number } | null>(null);
  const [typed, setTyped] = useState<string | null>(null); // erro de digitação (antes de sair do campo)
  const box = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const hourRef = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value), [value]);

  // abre com o valor atual (ou vazio) e põe o foco nas horas
  function openPanel() {
    const [h, m] = TIME_RE.test(value) ? value.split(":").map(Number) : [NaN, NaN];
    setDraft(Number.isNaN(h) ? null : { h, m });
    setOpen(true);
  }
  useEffect(() => {
    if (!open) return;
    hourRef.current?.focus();
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function close(focusBack = true) {
    setOpen(false);
    if (focusBack) toggle.current?.focus();
  }
  function commit(v: string) {
    setTyped(null);
    setText(v);
    onChange(v);
  }
  // primeiro toque num ajuste: começa às 18:00 (sem gravar nada até confirmar)
  const step = (part: "h" | "m", delta: number) =>
    setDraft((d) => {
      const cur = d ?? { h: 18, m: 0 };
      if (!d) return cur;
      return part === "h" ? { ...cur, h: wrap(cur.h + delta, 24) } : { ...cur, m: wrap(cur.m + delta, 60) };
    });

  function onSpinKey(part: "h" | "m", e: React.KeyboardEvent) {
    const map: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: part === "h" ? 3 : 10, PageDown: part === "h" ? -3 : -10 };
    if (e.key in map) { e.preventDefault(); step(part, map[e.key]); }
    else if (e.key === "Home") { e.preventDefault(); setDraft((d) => ({ ...(d ?? { h: 18, m: 0 }), [part]: 0 })); }
    else if (e.key === "End") { e.preventDefault(); setDraft((d) => ({ ...(d ?? { h: 18, m: 0 }), [part]: part === "h" ? 23 : 59 })); }
    else if (e.key === "Enter" && draft) { e.preventDefault(); commit(`${pad(draft.h)}:${pad(draft.m)}`); close(); }
  }

  const msgId = `${id}-msg`;
  const shown = typed ?? error;
  const draftText = draft ? `${pad(draft.h)}:${pad(draft.m)}` : null;

  return (
    <div className={`field tp ${open ? "is-open" : ""}`} ref={box} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); close(); } }}>
      <label htmlFor={`${id}-in`}>{label}</label>
      <div className="tp-control">
        <input
          id={`${id}-in`}
          className="input tp-input"
          inputMode="numeric"
          autoComplete="off"
          placeholder="--:--"
          maxLength={5}
          value={text}
          aria-invalid={!!shown}
          aria-describedby={shown || hint ? msgId : undefined}
          onChange={(e) => {
            const v = maskTime(e.target.value);
            setText(v);
            setTyped(null);
            if (TIME_RE.test(v)) onChange(v);
            else if (value) onChange(""); // apagou ou está digitando: o valor anterior deixa de valer
          }}
          onBlur={() => {
            if (!text) return setTyped(null);
            if (/^\d{1,2}$/.test(text) && Number(text) < 24) return commit(`${pad(Number(text))}:00`); // "19" → 19:00
            setTyped(TIME_RE.test(text) ? null : "Horário inválido. Use o formato 24 h, de 00:00 a 23:59.");
          }}
          onKeyDown={(e) => { if ((e.key === "ArrowDown" && e.altKey) || e.key === "F4") { e.preventDefault(); openPanel(); } }}
        />
        <button
          ref={toggle}
          type="button"
          className="tp-toggle"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          aria-label={value ? `Escolher horário. Selecionado: ${value}` : "Escolher horário"}
          onClick={() => (open ? close() : openPanel())}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" width="20" height="20"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        </button>
      </div>
      {shown ? <span id={msgId} className="error" role="alert">{shown}</span> : hint ? <span id={msgId} className="hint">{hint}</span> : null}

      {open && (
        <div id={`${id}-panel`} className="tp-panel" role="dialog" aria-label="Escolher o horário do jogo">
          <div className="tp-spins">
            <Spin label="Horas" refEl={hourRef} value={draft?.h ?? null} max={23} onStep={(d) => step("h", d)} onKey={(e) => onSpinKey("h", e)} />
            <span className="tp-colon" aria-hidden="true">:</span>
            <Spin label="Minutos" value={draft?.m ?? null} max={59} stepSize={5} onStep={(d) => step("m", d)} onKey={(e) => onSpinKey("m", e)} />
          </div>
          <p className="tp-tip">Setas do teclado ajustam de 1 em 1. Os botões dos minutos vão de 5 em 5.</p>
          <div className="tp-quick" role="group" aria-label="Horários comuns">
            {QUICK.map((q) => (
              <button key={q} type="button" className={`tp-chip ${value === q ? "is-on" : ""}`} aria-pressed={value === q}
                onClick={() => { commit(q); close(); }}>{q}</button>
            ))}
          </div>
          <div className="tp-actions">
            <button type="button" className="btn btn-ghost tp-cancel" onClick={() => close()}>Cancelar</button>
            <button type="button" className="btn btn-primary" disabled={!draftText} onClick={() => { if (draftText) { commit(draftText); close(); } }}>
              {draftText ? `Confirmar ${draftText}` : "Escolha a hora"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Spin({ label, value, max, stepSize = 1, onStep, onKey, refEl }: {
  label: string; value: number | null; max: number; stepSize?: number;
  onStep: (d: number) => void; onKey: (e: React.KeyboardEvent) => void; refEl?: React.RefObject<HTMLDivElement | null>;
}) {
  return (
    <div className="tp-spin">
      <button type="button" className="tp-step" tabIndex={-1} aria-label={`Aumentar ${label.toLowerCase()}`} onClick={() => onStep(stepSize)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18"><path d="M6 15l6-6 6 6" /></svg>
      </button>
      <div
        ref={refEl}
        className="tp-value"
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value == null ? "não escolhido" : pad(value)}
        onKeyDown={onKey}
      >
        {value == null ? "--" : pad(value)}
      </div>
      <button type="button" className="tp-step" tabIndex={-1} aria-label={`Diminuir ${label.toLowerCase()}`} onClick={() => onStep(-stepSize)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" width="18" height="18"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      <span className="tp-label" aria-hidden="true">{label}</span>
    </div>
  );
}
