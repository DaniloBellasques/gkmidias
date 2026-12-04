import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { bookingMessage, formatBRL, waLink, type CartLine } from "@gk/core";
import {
  getAvailability,
  getCatalog,
  getSports,
  isConfigured,
  previewQuote,
  quoteTravel,
  submitBooking,
  type CatalogItem,
  type DayStatus,
  type ServerQuote,
  type Sport,
  type TravelQuoteResponse,
} from "../lib/api";
import { useSettings } from "../components/Layout";
import "./Agendar.css";
import { TimePicker, TIME_RE } from "../components/TimePicker";

const STEPS = ["Data", "Jogo", "Cobertura", "Atletas", "Responsável", "Revisão"] as const;
const STEP_TITLES = ["Escolha a data", "Dados do jogo", "Formato e adicionais", "Atletas", "Seus dados", "Revise e envie"];
const ico = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const STEP_ICONS = [
  ico("M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"),
  ico("M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7l3.5 2.5-1.3 4h-4.4l-1.3-4zM12 7V3M15.5 9.5 20 8M14.2 13.5l2.6 3.8M9.8 13.5l-2.6 3.8M8.5 9.5 4 8"),
  ico("M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"),
  ico("M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20a6 6 0 0 1 12 0M16 11a3 3 0 1 0 0-6M21 20a6 6 0 0 0-4-5.6"),
  ico("M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"),
  ico("M5 12l4 4L19 6"),
];
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const brDate = (s: string) => s.split("-").reverse().join("/");
/** Fim do período reservado (horário do jogo + duração das partidas), no relógio de São Paulo. */
const endTime = (start: string, minutes: number) => {
  const [h, m] = start.split(":").map(Number);
  const t = h * 60 + m + minutes;
  const next = t >= 1440 ? " do dia seguinte" : "";
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}${next}`;
};
const hoursLabel = (min: number) => (min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`);

interface Game {
  sport: string;
  startTime: string;
  category: string;
  team: string;
  opponent: string;
  championship: string;
  venueName: string;
  address: string;
}
const emptyGame: Game = { sport: "", startTime: "", category: "", team: "", opponent: "", championship: "", venueName: "", address: "" };

export function Agendar() {
  const settings = useSettings();
  const navigate = useNavigate();
  // configurações do Studio: deslocamento (ligado/desligado, taxa fixa ou por km) e Pix automático do sinal
  const travelOn = !!settings?.travelEnabled;
  const perKm = travelOn && settings?.travelMethod === "per_km";
  const pixAuto = !!settings?.pixAuto;
  const [step, setStep] = useState(0);
  const [date, setDate] = useState<string | null>(null);
  const [game, setGame] = useState<Game>(emptyGame);
  const [format, setFormat] = useState<"package" | "single" | null>(null);
  const [mainId, setMainId] = useState<string | null>(null);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [extras, setExtras] = useState<Record<string, number>>({});
  const [athletes, setAthletes] = useState<number>(0);
  // partidas no mesmo dia e local: multiplicam o serviço principal e os adicionais (calculado no servidor)
  const [matches, setMatches] = useState<number>(1);
  const [roster, setRoster] = useState<{ name: string; jersey: string }[]>([]);
  const [cep, setCep] = useState({ value: "", number: "", status: "" as "" | "loading" | "ok" | "notfound" | "error" });
  const [contact, setContact] = useState({ name: "", whatsapp: "", email: "", notes: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [travel, setTravel] = useState<TravelQuoteResponse | null>(null);
  const [travelLoading, setTravelLoading] = useState(false);
  const [catalog, setCatalog] = useState<{ items: CatalogItem[]; addons: { item_id: string; addon_id: string }[] }>({ items: [], addons: [] });
  const [sports, setSports] = useState<Sport[]>([]);
  const [quote, setQuote] = useState<ServerQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ code: string; token: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void getCatalog().then((r) => r.ok && setCatalog(r.data));
    void getSports().then((r) => r.ok && setSports(r.data));
  }, []);

  // foco no título a cada etapa (leitor de tela e teclado)
  useEffect(() => {
    headingRef.current?.focus();
  }, [step, done]);

  const mains = catalog.items.filter((i) => i.kind === "package" && i.coverage_format === format);
  const main = catalog.items.find((i) => i.id === mainId) ?? null;
  const addonsForMain = main ? catalog.items.filter((i) => catalog.addons.some((a) => a.item_id === main.id && a.addon_id === i.id)) : [];
  // valor zero = serviço sob orçamento: aparece na página inicial, não entra no carrinho
  const extraItems = catalog.items.filter((i) => (i.kind === "service" || i.kind === "product") && i.unit_cents > 0);
  const needsAthletes = format === "package" || main?.model === "per_athlete";

  const cart: CartLine[] = useMemo(() => {
    const lines: CartLine[] = [];
    if (main) lines.push({ itemId: main.id, quantity: matches, athletes: athletes || undefined, addonIds });
    for (const [id, qty] of Object.entries(extras)) if (qty > 0) lines.push({ itemId: id, quantity: qty });
    return lines;
  }, [main, matches, athletes, addonIds, extras]);
  // mesma regra do servidor: maior duração entre os itens × partidas, até 12 h
  const coverageMin = useMemo(() => {
    const ds = cart.map((l) => (catalog.items.find((i) => i.id === l.itemId)?.duration_minutes ?? 0) * (l.quantity ?? 1)).filter((d) => d > 0);
    return Math.min(720, ds.length ? Math.max(...ds) : settings?.defaultEventMinutes ?? 120);
  }, [cart, catalog.items, settings?.defaultEventMinutes]);

  /** Consulta pública do ViaCEP: só o CEP sai do navegador. O endereço continua editável. */
  async function lookupCep(digits: string, number: string) {
    setCep((c) => ({ ...c, status: "loading" }));
    try {
      const r = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
      const d = (await r.json()) as { erro?: boolean; logradouro?: string; bairro?: string; localidade?: string; uf?: string };
      if (!r.ok || d.erro) return setCep((c) => ({ ...c, status: "notfound" }));
      const street = [d.logradouro, number.trim()].filter(Boolean).join(", ");
      const addr = `${street}${d.bairro ? ` - ${d.bairro}` : ""}, ${d.localidade}/${d.uf}, CEP ${digits.slice(0, 5)}-${digits.slice(5)}`;
      setGame((g) => ({ ...g, address: addr }));
      setTravel(null);
      setCep((c) => ({ ...c, status: "ok" }));
      if (number.trim() && perKm) void calcTravel(addr);
    } catch {
      setCep((c) => ({ ...c, status: "error" }));
    }
  }

  // orçamento sempre calculado no servidor
  useEffect(() => {
    if (cart.length === 0 || (needsAthletes && athletes < 1)) {
      setQuote(null);
      return;
    }
    const t = setTimeout(() => {
      void previewQuote(cart, travel?.travelQuoteId ?? null).then((r) => {
        if (r.ok) {
          setQuote(r.data);
          setQuoteError(null);
        } else setQuoteError(r.error);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [cart, travel?.travelQuoteId, needsAthletes, athletes]);

  const calcTravel = async (addr: string = game.address) => {
    if (!perKm || addr.trim().length < 8) return;
    setTravelLoading(true);
    const r = await quoteTravel(addr.trim());
    setTravel(r.ok ? r.data : { status: "pending", reason: r.error });
    setTravelLoading(false);
  };

  const validate = (s: number): boolean => {
    const e: Record<string, string> = {};
    if (s === 0 && !date) e.date = "Escolha a data do jogo";
    if (s === 1) {
      if (!game.sport) e.sport = "Escolha o esporte";
      if (!TIME_RE.test(game.startTime)) e.startTime = "Informe o horário do jogo (de 00:00 a 23:59)";
      if (!game.category.trim()) e.category = "Informe a categoria";
      if (game.team.trim().length < 2) e.team = "Informe o clube ou time";
      if (game.championship.trim().length < 2) e.championship = "Informe o campeonato";
      if (game.venueName.trim().length < 2) e.venueName = "Informe o local";
      if (game.address.trim().length < 8) e.address = "Informe o endereço com número, bairro e cidade";
      if (travel?.status === "out_of_area") e.address = "Esse endereço está fora da área atendida. Fale com a GK pelo WhatsApp.";
      if (travelOn) {
        const d = cep.value.replace(/\D/g, "");
        if (d.length !== 8) e.cep = "Informe o CEP do local (8 números)";
        else if (cep.status === "notfound") e.cep = "CEP não encontrado. Confira os números.";
      }
    }
    if (s === 2) {
      if (!format) e.format = "Escolha o formato da cobertura";
      else if (mains.length > 0 && !mainId) e.main = "Escolha a cobertura";
      else if (cart.length === 0) e.main = "Escolha ao menos um serviço";
    }
    if (s === 3 && needsAthletes && athletes < 1) e.athletes = "Informe quantos atletas entram no pacote";
    if (s === 3 && roster.some((r) => r.name.trim() && (r.name.trim().length < 2 || !/^[0-9A-Za-z]{0,4}$/.test(r.jersey.trim()))))
      e.roster = "Confira os atletas: nome com pelo menos 2 letras e camisa com até 4 números ou letras";
    if (s === 4) {
      if (contact.name.trim().length < 3) e.name = "Informe seu nome";
      const d = contact.whatsapp.replace(/\D/g, "");
      if (d.length < 10 || d.length > 11) e.whatsapp = "Informe o WhatsApp com DDD";
      if (contact.email && !/^\S+@\S+\.\S+$/.test(contact.email)) e.email = "E-mail inválido";
      else if (pixAuto && !contact.email.trim()) e.email = "Informe o e-mail: ele identifica o pagamento do Pix";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const next = () => {
    if (!validate(step)) return;
    if (step === 1 && !travel && !travelLoading) void calcTravel();
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const back = () => {
    setErrors({});
    setStep((s) => Math.max(0, s - 1));
  };

  const submit = async () => {
    for (let s = 0; s < 5; s++) if (!validate(s)) return setStep(s);
    if (!accepted) return setErrors({ accept: "Para enviar, aceite os termos" });
    setSending(true);
    setSubmitError(null);
    const r = await submitBooking({
      date,
      format,
      athletes: needsAthletes ? athletes : undefined,
      travelQuoteId: perKm ? travel?.travelQuoteId ?? null : null,
      game: { ...game, cep: cep.value.replace(/\D/g, "") || undefined },
      cart,
      contact,
      acceptTerms: accepted,
      roster: roster.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), jersey: r.jersey.trim() })),
    });
    setSending(false);
    // com Pix automático o horário já está segurado: vai direto para a página do pedido, onde o Pix aparece
    if (r.ok && r.data.status === "awaiting_deposit") navigate(`/pedido/${r.data.code}?t=${r.data.token}`);
    else if (r.ok) setDone({ code: r.data.code, token: r.data.token });
    else setSubmitError(r.error);
  };

  if (done) {
    const msg = bookingMessage({
      code: done.code, date: date!, startTime: game.startTime, sport: game.sport, category: game.category, team: game.team,
      opponent: game.opponent || undefined, championship: game.championship, venueName: game.venueName, format: format!,
      athletes: needsAthletes ? athletes : undefined, contactName: contact.name,
    });
    return (
      <div className="book wrap">
        <div className="book-done">
          <h1 tabIndex={-1} ref={headingRef}>Pedido enviado</h1>
          <p className="lead">
            Seu código é <strong className="score code">{done.code}</strong>. A GK confere a agenda e envia a confirmação e o link do sinal pelo WhatsApp.
            A data só fica reservada depois do pagamento do sinal.
          </p>
          <div className="hero-ctas">
            <Link className="btn btn-primary" to={`/pedido/${done.code}?t=${done.token}`}>Acompanhar pedido</Link>
            {settings?.whatsapp && (
              <a className="btn btn-ghost" href={waLink(settings.whatsapp, msg)} target="_blank" rel="noopener noreferrer">
                Avisar a GK no WhatsApp
              </a>
            )}
          </div>
          <p className="hint">Guarde o link “Acompanhar pedido”: é por ele que você vê o status, paga o sinal e recebe o material.</p>
          <button className="linkish" onClick={() => location.reload()}>Marcar outro jogo</button>
        </div>
      </div>
    );
  }

  return (
    <div className="book wrap">
      <header className="book-head">
        <h1 tabIndex={-1} ref={headingRef}>
          Agende a cobertura do seu jogo
          <span className="sr-only"> — etapa {step + 1} de 6: {STEPS[step]}</span>
        </h1>
        <p className="book-sub">Leva poucos minutos. O orçamento aparece ao lado enquanto você preenche.</p>
        <ol className="steps" aria-label="Etapas">
          {STEPS.map((s, i) => (
            <li key={s} className={i === step ? "is-current" : i < step ? "is-done" : ""} aria-current={i === step ? "step" : undefined}>
              <span className="score">{i + 1}</span>
              <span className="steps-label">{s}</span>
            </li>
          ))}
        </ol>
        {!isConfigured && <p className="notice">O agendamento online ainda não está conectado. Você pode navegar pelas etapas, mas o envio fica desativado.</p>}
      </header>

      <div className="book-body">
        <div className="book-step">
          <div className="panel-head">
            <span className="panel-icon" aria-hidden="true">{STEP_ICONS[step]}</span>
            <h2>{STEP_TITLES[step]}</h2>
            <span className="panel-count score">{step + 1}/6</span>
          </div>
          {step === 0 && <Calendar value={date} onChange={(d) => { setDate(d); setErrors({}); }} error={errors.date} />}

          {step === 1 && (
            <div className="grid-2">
              <Field label="Esporte" error={errors.sport}>
                {sports.length > 0 ? (
                  <select className="select" value={game.sport} onChange={(e) => setGame({ ...game, sport: e.target.value, category: "" })} aria-invalid={!!errors.sport}>
                    <option value="">Escolha</option>
                    {sports.map((s) => <option key={s.id}>{s.name}</option>)}
                  </select>
                ) : (
                  <input className="input" value={game.sport} onChange={(e) => setGame({ ...game, sport: e.target.value })} aria-invalid={!!errors.sport} />
                )}
              </Field>
              <TimePicker label="Horário do jogo" value={game.startTime} onChange={(v) => setGame((g) => ({ ...g, startTime: v }))} error={errors.startTime}
                hint="Horário de início do jogo, no formato 24 h" />
              <Field label="Categoria" error={errors.category} hint="Ex.: Sub-13, adulto, feminino">
                {(() => {
                  const cats = sports.find((s) => s.name === game.sport)?.categories ?? [];
                  return cats.length ? (
                    <select className="select" value={game.category} onChange={(e) => setGame({ ...game, category: e.target.value })} aria-invalid={!!errors.category}>
                      <option value="">Escolha</option>
                      {cats.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  ) : (
                    <input className="input" value={game.category} onChange={(e) => setGame({ ...game, category: e.target.value })} aria-invalid={!!errors.category} />
                  );
                })()}
              </Field>
              <Field label="Seu clube ou time" error={errors.team}>
                <input className="input" value={game.team} onChange={(e) => setGame({ ...game, team: e.target.value })} aria-invalid={!!errors.team} autoComplete="organization" />
              </Field>
              <Field label="Adversário (se houver)">
                <input className="input" value={game.opponent} onChange={(e) => setGame({ ...game, opponent: e.target.value })} />
              </Field>
              <Field label="Campeonato" error={errors.championship}>
                <input className="input" value={game.championship} onChange={(e) => setGame({ ...game, championship: e.target.value })} aria-invalid={!!errors.championship} />
              </Field>
              <Field label="Local do jogo" error={errors.venueName} hint="Nome do ginásio, arena ou campo">
                <input className="input" value={game.venueName} onChange={(e) => setGame({ ...game, venueName: e.target.value })} aria-invalid={!!errors.venueName} />
              </Field>
              <div className="cep-row">
                <Field label="CEP do local" error={errors.cep} hint={cep.status === "notfound" ? "CEP não encontrado. Preencha o endereço abaixo." : cep.status === "error" ? "Não foi possível consultar o CEP agora. Preencha o endereço abaixo." : travelOn ? "Usado para o deslocamento e para preencher o endereço" : "Preenche o endereço automaticamente"}>
                  <input
                    className="input"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    placeholder="00000-000"
                    value={cep.value}
                    aria-invalid={!!errors.cep}
                    onChange={(e) => {
                      const d = e.target.value.replace(/\D/g, "").slice(0, 8);
                      setCep((c) => ({ ...c, value: d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d, status: "" }));
                      if (d.length === 8) void lookupCep(d, cep.number);
                    }}
                  />
                </Field>
                <Field label="Número">
                  <input
                    className="input"
                    inputMode="numeric"
                    value={cep.number}
                    onChange={(e) => setCep((c) => ({ ...c, number: e.target.value.slice(0, 10) }))}
                    onBlur={() => cep.value.replace(/\D/g, "").length === 8 && void lookupCep(cep.value.replace(/\D/g, ""), cep.number)}
                  />
                </Field>
              </div>
              {cep.status === "loading" && <p className="hint">Consultando o CEP…</p>}
              <Field label="Endereço do local" error={errors.address} hint={perKm ? "Rua, número, bairro e cidade — usado para calcular o deslocamento" : "Rua, número, bairro e cidade"}>
                <input
                  className="input"
                  value={game.address}
                  onChange={(e) => { setGame({ ...game, address: e.target.value }); setTravel(null); }}
                  onBlur={() => void calcTravel(game.address)}
                  aria-invalid={!!errors.address}
                  autoComplete="street-address"
                />
              </Field>
              {perKm && <TravelNote travel={travel} loading={travelLoading} />}
            </div>
          )}

          {step === 2 && (
            <div className="stack">
              <fieldset className="choice-set">
                <legend>Como vai ser a cobertura?</legend>
                <label className={`choice ${format === "package" ? "is-on" : ""}`}>
                  <input type="radio" name="format" checked={format === "package"} onChange={() => { setFormat("package"); setMainId(null); setAddonIds([]); }} />
                  <strong>Pacote</strong>
                  <span>O time ou a família contrata a cobertura e recebe o álbum completo do jogo.</span>
                </label>
                <label className={`choice ${format === "single" ? "is-on" : ""}`}>
                  <input type="radio" name="format" checked={format === "single"} onChange={() => { setFormat("single"); setMainId(null); setAddonIds([]); }} />
                  <strong>Avulso</strong>
                  <span>As fotos ficam à venda na Banlek e cada pessoa compra as que quiser.</span>
                </label>
                {errors.format && <p className="error">{errors.format}</p>}
              </fieldset>

              {format && mains.length > 0 && (
                <fieldset className="choice-set">
                  <legend>Cobertura</legend>
                  {mains.map((m) => (
                    <label key={m.id} className={`choice row ${mainId === m.id ? "is-on" : ""}`}>
                      <input type="radio" name="main" checked={mainId === m.id} onChange={() => { setMainId(m.id); setAddonIds([]); }} />
                      <strong>{m.name}</strong>
                      {m.description && <span>{m.description}</span>}
                      <em className="score">{formatBRL(m.unit_cents)}{m.model === "per_athlete" ? " por atleta" : m.model === "per_hour" ? " por hora" : ""}</em>
                    </label>
                  ))}
                  {errors.main && <p className="error">{errors.main}</p>}
                </fieldset>
              )}
              {main && (
                <Field label="Quantas partidas?" hint="No mesmo dia e local. O valor e a duração acompanham a quantidade.">
                  <Stepper label="Quantidade de partidas" value={matches} onChange={(v) => setMatches(Math.max(1, v))} min={1} max={10} />
                </Field>
              )}
              {format === "single" && mains.length === 0 && catalog.items.length > 0 && (
                <p className="notice">A cobertura avulsa é combinada direto com a GK. {settings?.whatsapp ? "Chame no WhatsApp para saber o valor." : ""}</p>
              )}
              {format && mains.length === 0 && catalog.items.length === 0 && (
                <p className="notice">Os serviços ainda estão sendo cadastrados. Envie a solicitação pelo WhatsApp por enquanto.</p>
              )}

              {addonsForMain.length > 0 && (
                <fieldset className="choice-set addons">
                  <legend>Adicionais</legend>
                  {addonsForMain.map((a) => (
                    <label key={a.id} className={`choice row ${addonIds.includes(a.id) ? "is-on" : ""}`}>
                      <input type="checkbox" checked={addonIds.includes(a.id)} onChange={(e) => setAddonIds((ids) => (e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id)))} />
                      <strong>{a.name}</strong>
                      {a.description && <span>{a.description}</span>}
                      <em className="score">+ {formatBRL(a.unit_cents)}</em>
                    </label>
                  ))}
                </fieldset>
              )}

              {format && extraItems.length > 0 && (
                <fieldset className="choice-set">
                  <legend>Quer incluir mais alguma coisa?</legend>
                  {extraItems.map((x) => (
                    <div key={x.id} className={`choice row qty ${extras[x.id] ? "is-on" : ""}`}>
                      <strong>{x.name}</strong>
                      {x.description && <span>{x.description}</span>}
                      <em className="score">{formatBRL(x.unit_cents)}</em>
                      <Stepper
                        label={`Quantidade de ${x.name}`}
                        value={extras[x.id] ?? 0}
                        onChange={(v) => setExtras((e) => ({ ...e, [x.id]: v }))}
                        max={20}
                      />
                    </div>
                  ))}
                </fieldset>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="stack">
              {needsAthletes ? (
                <Field label="Quantos atletas entram no pacote?" error={errors.athletes} hint="Você pode ajustar depois com a GK, antes do pagamento do sinal.">
                  <Stepper label="Quantidade de atletas" value={athletes} onChange={setAthletes} max={200} big />
                </Field>
              ) : (
                <p className="lead">No formato avulso não é preciso informar atletas: cada pessoa compra as próprias fotos na Banlek.</p>
              )}
              <fieldset className="roster">
                <legend>Atletas e número da camisa (opcional)</legend>
                <p className="hint">Ajuda a GK a encontrar cada atleta nas fotos e no vídeo.</p>
                {roster.map((r, i) => (
                  <div key={i} className="roster-row">
                    <input className="input" aria-label={`Nome do atleta ${i + 1}`} placeholder="Nome do atleta" maxLength={80} value={r.name}
                      onChange={(e) => setRoster((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <input className="input roster-jersey" aria-label={`Número da camisa do atleta ${i + 1}`} placeholder="Nº" inputMode="numeric" maxLength={4} value={r.jersey}
                      onChange={(e) => setRoster((l) => l.map((x, j) => (j === i ? { ...x, jersey: e.target.value.replace(/[^0-9A-Za-z]/g, "") } : x)))} />
                    <button type="button" className="roster-del" aria-label={`Remover atleta ${i + 1}`} onClick={() => setRoster((l) => l.filter((_, j) => j !== i))}>×</button>
                  </div>
                ))}
                {roster.length < 30 && (
                  <button type="button" className="btn btn-ghost roster-add" onClick={() => setRoster((l) => [...l, { name: "", jersey: "" }])}>Adicionar atleta</button>
                )}
                {errors.roster && <p className="error">{errors.roster}</p>}
              </fieldset>
              <p className="hint">
                Atletas menores de idade precisam da <Link to="/autorizacao">autorização de imagem</Link> assinada por um responsável.
              </p>
            </div>
          )}

          {step === 4 && (
            <div className="grid-2">
              <Field label="Seu nome" error={errors.name}>
                <input className="input" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} aria-invalid={!!errors.name} autoComplete="name" />
              </Field>
              <Field label="WhatsApp com DDD" error={errors.whatsapp}>
                <input className="input" inputMode="tel" value={contact.whatsapp} onChange={(e) => setContact({ ...contact, whatsapp: e.target.value })} aria-invalid={!!errors.whatsapp} autoComplete="tel" placeholder="(11) 90000-0000" />
              </Field>
              <Field label={pixAuto ? "E-mail" : "E-mail (opcional)"} error={errors.email} hint={pixAuto ? "Identifica o pagamento do Pix" : undefined}>
                <input className="input" type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} aria-invalid={!!errors.email} autoComplete="email" />
              </Field>
              <Field label="Observações (opcional)">
                <textarea className="textarea" rows={3} value={contact.notes} onChange={(e) => setContact({ ...contact, notes: e.target.value })} />
              </Field>
            </div>
          )}

          {step === 5 && (
            <div className="stack review">
              <dl className="review-list">
                <div><dt>Data e horário do jogo</dt><dd>{date && brDate(date)} às {game.startTime}</dd></div>
                <div><dt>Período reservado</dt><dd>{game.startTime} às {endTime(game.startTime, coverageMin)} ({hoursLabel(coverageMin)}{matches > 1 ? `, ${matches} partidas` : ""}), mais o tempo de deslocamento</dd></div>
                <div><dt>Jogo</dt><dd>{game.team}{game.opponent && ` x ${game.opponent}`} — {game.sport}, {game.category}</dd></div>
                <div><dt>Campeonato</dt><dd>{game.championship}</dd></div>
                <div><dt>Local</dt><dd>{game.venueName} — {game.address}</dd></div>
                <div><dt>Formato</dt><dd>{format === "package" ? `Pacote · ${athletes} atletas` : "Avulso"}</dd></div>
                <div><dt>Responsável</dt><dd>{contact.name} — {contact.whatsapp}</dd></div>
              </dl>
              <label className={`accept ${errors.accept ? "is-invalid" : ""}`}>
                <input type="checkbox" checked={accepted} onChange={(e) => { setAccepted(e.target.checked); setErrors({}); }} aria-invalid={!!errors.accept} aria-describedby={errors.accept ? "accept-err" : undefined} />
                <span>
                  Li e aceito os <Link to="/termos" target="_blank">Termos de serviço</Link>, a política de{" "}
                  <Link to="/pagamentos" target="_blank">Pagamentos e cancelamento</Link> (sinal de 30% para garantir a data, saldo no dia do jogo,
                  devolução do sinal se eu cancelar até {settings?.cancelRefundHours ?? 24} horas antes) e a{" "}
                  <Link to="/privacidade" target="_blank">Política de privacidade</Link>.
                </span>
              </label>
              {errors.accept && <p className="error" id="accept-err">{errors.accept}</p>}
              {submitError && <p className="error" role="alert">{submitError}</p>}
            </div>
          )}

          <div className="book-nav">
            {step > 0 && <button className="btn btn-ghost" onClick={back}>Voltar</button>}
            {step < 5 ? (
              <button className="btn btn-primary" onClick={next}>Continuar</button>
            ) : (
              <button className="btn btn-primary" onClick={() => void submit()} disabled={sending || !isConfigured}>
                {sending ? "Enviando…" : "Enviar pedido"}
              </button>
            )}
          </div>
        </div>

        <QuotePanel quote={quote} error={quoteError} travel={travel} pixAuto={pixAuto} holdMinutes={settings?.pixHoldMinutes ?? 30} visible={step >= 2}
          when={date && TIME_RE.test(game.startTime) ? { date: brDate(date), time: game.startTime, until: endTime(game.startTime, coverageMin) } : null} />
      </div>
    </div>
  );
}

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label>
        {label}
        {children}
      </label>
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="error" role="alert">{error}</span>}
    </div>
  );
}

function Stepper({ value, onChange, max, min = 0, label, big }: { value: number; onChange: (v: number) => void; max: number; min?: number; label: string; big?: boolean }) {
  return (
    <div className={`stepper ${big ? "is-big" : ""}`}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label={`Diminuir ${label}`} disabled={value <= min}>−</button>
      <input
        className="score"
        inputMode="numeric"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Math.min(max, Math.max(min, Number(e.target.value.replace(/\D/g, "")) || min)))}
      />
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label={`Aumentar ${label}`} disabled={value >= max}>+</button>
    </div>
  );
}

/** Linha do deslocamento: sempre ocupa o mesmo espaço, para o botão "Continuar" não mudar de lugar
 * no meio do clique (o cálculo começa quando o campo de endereço perde o foco). */
function TravelNote({ travel, loading }: { travel: TravelQuoteResponse | null; loading: boolean }) {
  let text: React.ReactNode = "";
  let cls = "hint travel";
  if (loading) text = "Calculando o deslocamento…";
  else if (travel?.status === "ok") text = `${travel.oneWayKm} km até o local · deslocamento ${travel.feeCents ? formatBRL(travel.feeCents) : "sem custo"}`;
  else if (travel?.status === "out_of_area") { text = "Endereço fora da área atendida."; cls = "error travel"; }
  else if (travel) text = travel.reason ?? "O deslocamento será calculado pela GK.";
  return <p className={cls} aria-live="polite">{text}</p>;
}

function QuotePanel({ quote, error, travel, pixAuto, holdMinutes, visible, when }: { quote: ServerQuote | null; error: string | null; travel: TravelQuoteResponse | null; pixAuto: boolean; holdMinutes: number; visible: boolean; when: { date: string; time: string; until: string } | null }) {
  void visible; // o resumo fica sempre visível; antes da etapa 3 mostra a orientação
  return (
    <aside className="quote-wrap" aria-live="polite" aria-label="Orçamento">
      <div className="quote-brand">
        <img src="/mascote-gk.png" alt="" width="50" height="56" />
        <div>
          <p className="quote-brand-name">GK Mídias</p>
          <p className="t-caption">Fotografia, vídeo e design esportivo</p>
        </div>
      </div>
      <div className="quote">
      <h2>Resumo do pedido</h2>
      {when && <p className="quote-when">Jogo em <strong>{when.date}</strong> às <strong className="score">{when.time}</strong><small>Cobertura reservada até {when.until}</small></p>}
      {error && <p className="error">{error}</p>}
      {!quote ? (
        <p className="hint">Escolha a cobertura para ver os valores.</p>
      ) : (
        <>
          <ul className="quote-lines">
            {quote.lines.map((l, i) => (
              <li key={i} className={l.parentItemId ? "is-addon" : ""}>
                <span>{l.name}<small>{l.detail}</small></span>
                <span className="score">{formatBRL(l.amount)}</span>
              </li>
            ))}
            {quote.travelRule !== "desativado" && (
              <li>
                <span>Deslocamento{travel?.oneWayKm != null && <small>{travel.oneWayKm} km</small>}</span>
                <span className="score">{quote.travelStatus === "pending" ? "a calcular" : formatBRL(quote.travel)}</span>
              </li>
            )}
          </ul>
          <div className="quote-total">
            <span>Total estimado{quote.provisional && <small> (deslocamento a calcular)</small>}</span>
            <strong className="score">{formatBRL(quote.total)}</strong>
          </div>
          <div className="quote-split">
            <div><span>Sinal (30%)</span><strong className="score">{formatBRL(quote.deposit)}</strong></div>
            <div><span>Saldo (70%)</span><strong className="score">{formatBRL(quote.balance)}</strong></div>
          </div>
          <p className="quote-secure">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11V8a6 6 0 1 1 12 0v3M5 11h14v10H5z" /></svg>
            {pixAuto
              ? `O sinal é pago por Pix logo depois do envio. O horário fica guardado por ${holdMinutes} minutos e é confirmado quando o pagamento cair.`
              : "O sinal só é cobrado depois que a GK confirma a data, por Pix."}
          </p>
        </>
      )}
      </div>
    </aside>
  );
}

function Calendar({ value, onChange, error }: { value: string | null; onChange: (d: string) => void; error?: string }) {
  const today = new Date();
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [status, setStatus] = useState<Record<string, DayStatus>>({});
  const [loadError, setLoadError] = useState<string | null>(null);

  const first = cursor;
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);

  const load = () => {
    setLoadError(null);
    void getAvailability(iso(first), iso(last)).then((r) => (r.ok ? setStatus(r.data) : setLoadError(r.error)));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [cursor]);

  const cells: (Date | null)[] = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(null);
  for (let d = 1; d <= last.getDate(); d++) cells.push(new Date(cursor.getFullYear(), cursor.getMonth(), d));

  const isPastMonth = cursor <= new Date(today.getFullYear(), today.getMonth(), 1);

  return (
    <div className="cal">
      <div className="cal-head">
        <button className="icon-btn" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} disabled={isPastMonth} aria-label="Mês anterior">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <h2 className="cal-title" aria-live="polite">{MONTHS[cursor.getMonth()]} {cursor.getFullYear()}</h2>
        <button className="icon-btn" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Próximo mês">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
      {loadError && isConfigured && (
        <p className="notice">
          Não foi possível carregar a agenda agora. <button className="linkish" onClick={load}>Tentar de novo</button>
        </p>
      )}
      {/* grupo de botões (não "grid": cada botão já anuncia a data completa e a situação do dia) */}
      <div className="cal-grid" role="group" aria-label="Escolha a data">
        {WEEKDAYS.map((w) => <span key={w} className="cal-wd" aria-hidden="true">{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const key = iso(d);
          const past = d < new Date(today.getFullYear(), today.getMonth(), today.getDate());
          const st: DayStatus = past ? "full" : (status[key] ?? "check");
          const selected = value === key;
          return (
            <button
              key={key}
              type="button"
              className={`cal-day is-${st} ${selected ? "is-selected" : ""}`}
              disabled={st === "full"}
              aria-pressed={selected}
              aria-label={`${d.getDate()} de ${MONTHS[d.getMonth()]}: ${st === "available" ? "com vagas" : st === "check" ? "a consultar" : "indisponível"}`}
              onClick={() => onChange(key)}
            >
              <span className="score">{d.getDate()}</span>
            </button>
          );
        })}
      </div>
      <ul className="cal-legend">
        <li><i className="is-available" /> Dia com vagas</li>
        <li><i className="is-check" /> A consultar</li>
        <li><i className="is-selected" /> Seu dia</li>
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      {value && <p className="lead">Data escolhida: <strong>{brDate(value)}</strong></p>}
    </div>
  );
}
