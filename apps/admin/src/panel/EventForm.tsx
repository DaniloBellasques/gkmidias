import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { friendly, SITE_URL, supabase, type Championship, type EventRow, type Team } from "../lib/sb";
import { isSlug, slugify } from "../lib/slug";
import { Status } from "./Events";
import { eventAdapter, MediaLibrary } from "./MediaLibrary";
import { MEDIA_COLS, removeMedia, type Media } from "../lib/media";

type Form = {
  title: string; slug: string; sport: string; category: string; starts_at: string; venue_name: string; city: string;
  championship_id: string; home_team_id: string; away_team_id: string; description: string; banlek_album_url: string;
};
const EMPTY: Form = { title: "", slug: "", sport: "", category: "", starts_at: "", venue_name: "", city: "", championship_id: "", home_team_id: "", away_team_id: "", description: "", banlek_album_url: "" };

/** ISO (UTC) → valor de <input type="datetime-local"> no fuso do navegador, e o caminho inverso. */
const toLocal = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocal = (v: string) => new Date(v).toISOString();
const orNull = (s: string) => (s.trim() === "" ? null : s.trim());

export function EventForm() {
  const { id } = useParams();
  const isNew = !id;
  const nav = useNavigate();
  const [ev, setEv] = useState<EventRow | null>(null);
  const [f, setF] = useState<Form>(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [teams, setTeams] = useState<Team[]>([]);
  const [champs, setChamps] = useState<Championship[]>([]);
  const [loading, setLoading] = useState(!isNew);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // mensagem do primeiro salvamento sobrevive à troca de /eventos/novo para /eventos/:id
  const [saved, setSaved] = useState<string | null>((useLocation().state as { saved?: string } | null)?.saved ?? null);

  const loadOptions = async () => {
    const [t, c] = await Promise.all([
      supabase!.from("teams").select("*").order("name"),
      supabase!.from("championships").select("*").order("name"),
    ]);
    setTeams((t.data ?? []) as Team[]);
    setChamps((c.data ?? []) as Championship[]);
  };

  useEffect(() => {
    void loadOptions();
    if (isNew) return;
    void supabase!.from("public_events").select("*").eq("id", id).maybeSingle().then(({ data, error }) => {
      setLoading(false);
      if (error) return setError(friendly(error.message));
      if (!data) return setError("Evento não encontrado.");
      const e = data as EventRow;
      setEv(e);
      setSlugTouched(true);
      setF({
        title: e.title, slug: e.slug, sport: e.sport ?? "", category: e.category ?? "", starts_at: toLocal(e.starts_at),
        venue_name: e.venue_name ?? "", city: e.city ?? "", championship_id: e.championship_id ?? "", home_team_id: e.home_team_id ?? "",
        away_team_id: e.away_team_id ?? "", description: e.description ?? "", banlek_album_url: e.banlek_album_url ?? "",
      });
    });
  }, [id, isNew]);

  const set = (k: keyof Form) => (e: { target: { value: string } }) => {
    const v = e.target.value;
    setSaved(null);
    setF((prev) => {
      const next = { ...prev, [k]: v };
      // endereço sugerido a partir do título e da data, até a pessoa editar o campo
      if (!slugTouched && (k === "title" || k === "starts_at")) next.slug = slugify(`${next.title} ${next.starts_at.slice(0, 10)}`);
      return next;
    });
  };

  function validate(): string | null {
    if (!f.title.trim()) return "Informe o título do evento.";
    if (!f.starts_at) return "Informe a data e a hora.";
    if (!isSlug(f.slug)) return "Endereço da página inválido: use letras minúsculas, números e hífens.";
    if (f.banlek_album_url && !/^https:\/\//.test(f.banlek_album_url.trim())) return "O link da Banlek precisa começar com https://";
    if (f.home_team_id && f.home_team_id === f.away_team_id) return "Escolha equipes diferentes.";
    return null;
  }

  async function save(status: "draft" | "published") {
    const v = validate();
    if (v) return setError(v);
    setBusy(true); setError(null); setSaved(null);
    const row = {
      title: f.title.trim(), slug: f.slug, sport: orNull(f.sport), category: orNull(f.category), starts_at: fromLocal(f.starts_at),
      venue_name: orNull(f.venue_name), city: orNull(f.city), championship_id: orNull(f.championship_id), home_team_id: orNull(f.home_team_id),
      away_team_id: orNull(f.away_team_id), description: orNull(f.description), banlek_album_url: orNull(f.banlek_album_url), status,
    };
    const q = isNew ? supabase!.from("public_events").insert(row) : supabase!.from("public_events").update(row).eq("id", id!);
    const { data, error } = await q.select("*").single();
    setBusy(false);
    if (error) return setError(friendly(error.message));
    const e = data as EventRow;
    setEv(e);
    const msg = status === "published" ? "Publicado. A página já está no ar." : "Rascunho salvo. Não aparece no site.";
    if (isNew) return nav(`/eventos/${e.id}`, { replace: true, state: { saved: msg } });
    setSaved(msg);
  }

  async function remove() {
    if (!ev) return;
    setBusy(true);
    // fotos enviadas para esta galeria saem junto (cadastro e arquivos), sem deixar arquivo órfão no Storage
    const own = await supabase!.from("media_assets").select(MEDIA_COLS).like("storage_path", `eventos/${ev.id}/%`);
    for (const m of (own.data ?? []) as unknown as Media[]) await removeMedia(m).catch(() => undefined);
    const { error } = await supabase!.from("public_events").delete().eq("id", ev.id);
    setBusy(false);
    if (error) return setError(friendly(error.message));
    nav("/eventos");
  }

  if (loading) return <p className="muted">Carregando…</p>;
  if (!isNew && !ev) return <><p className="error" role="alert">{error}</p><Link to="/eventos">Voltar para eventos</Link></>;

  const pageUrl = `${SITE_URL}/eventos/${ev?.slug ?? f.slug}`;
  return (
    <section>
      <p className="crumb"><Link to="/eventos">Eventos</Link> / {isNew ? "Novo" : ev?.title}</p>
      <div className="page-head">
        <h1>{isNew ? "Novo evento" : "Editar evento"}</h1>
        {ev && <Status s={ev.status} />}
      </div>
      {ev?.status === "published" && (
        <p className="notice">
          Página pública: <a href={pageUrl} target="_blank" rel="noopener noreferrer">{SITE_URL ? pageUrl : `/eventos/${ev.slug}`}</a>
          {!SITE_URL && <span className="muted"> (defina VITE_SITE_URL para ver o endereço completo)</span>}
        </p>
      )}

      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(ev?.status ?? "draft"); }}>
        <fieldset>
          <legend>O jogo</legend>
          <label className="span2">Título<input required value={f.title} onChange={set("title")} placeholder="Final da Copa ABC Sub-13" /></label>
          <label>Data e hora<input type="datetime-local" required value={f.starts_at} onChange={set("starts_at")} /></label>
          <label>Modalidade<input value={f.sport} onChange={set("sport")} placeholder="Futsal" list="sports" /></label>
          <label>Categoria<input value={f.category} onChange={set("category")} placeholder="Sub-13" /></label>
          <label>Local<input value={f.venue_name} onChange={set("venue_name")} placeholder="Ginásio Poliesportivo" /></label>
          <label>Cidade<input value={f.city} onChange={set("city")} placeholder="São Bernardo do Campo" /></label>
          <datalist id="sports"><option value="Futebol" /><option value="Futsal" /><option value="Society" /><option value="Vôlei" /><option value="Basquete" /></datalist>
        </fieldset>

        <fieldset>
          <legend>Equipes e campeonato</legend>
          <PickOrCreate label="Mandante" table="teams" value={f.home_team_id} options={teams} onChange={(v) => set("home_team_id")({ target: { value: v } })} onCreated={loadOptions} />
          <PickOrCreate label="Visitante" table="teams" value={f.away_team_id} options={teams} onChange={(v) => set("away_team_id")({ target: { value: v } })} onCreated={loadOptions} />
          <PickOrCreate label="Campeonato" table="championships" value={f.championship_id} options={champs} onChange={(v) => set("championship_id")({ target: { value: v } })} onCreated={loadOptions} />
        </fieldset>

        <fieldset>
          <legend>Página e venda de fotos</legend>
          <label className="span2">
            Endereço da página
            <span className="prefix-input"><span>/eventos/</span>
              <input value={f.slug} onChange={(e) => { setSlugTouched(true); set("slug")({ target: { value: e.target.value.toLowerCase() } }); }} aria-describedby="slug-help" />
            </span>
            <small id="slug-help" className="muted">Gerado a partir do título. Evite mudar depois de divulgar o link.</small>
          </label>
          <label className="span2">
            Link do álbum na Banlek
            <input type="url" value={f.banlek_album_url} onChange={set("banlek_album_url")} placeholder="https://…" />
            <small className="muted">Com o link, a página mostra o botão para comprar as fotos.</small>
          </label>
          <label className="span2">Descrição<textarea rows={3} value={f.description} onChange={set("description")} /></label>
        </fieldset>

        {error && <p className="error" role="alert">{error}</p>}
        {saved && <p className="ok" role="status">{saved}</p>}

        <div className="actions">
          {(!ev || ev.status === "draft") && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => void save("published")}>Publicar</button>
              <button type="button" className="btn-quiet" disabled={busy} onClick={() => void save("draft")}>Salvar rascunho</button>
            </>
          )}
          {ev?.status === "published" && (
            <>
              <button type="button" className="btn" disabled={busy} onClick={() => void save("published")}>Salvar alterações</button>
              <button type="button" className="btn-quiet" disabled={busy} onClick={() => void save("draft")}>Tirar do ar</button>
            </>
          )}
          {ev && <ConfirmButton label="Excluir evento" confirm="Confirmar exclusão" disabled={busy} onConfirm={remove} />}
        </div>
      </form>

      {ev ? <EventGallery ev={ev} onCover={(cover) => setEv({ ...ev, cover_media_id: cover })} /> : <p className="muted gallery-hint">Salve o evento para enviar as fotos.</p>}
    </section>
  );
}

/** Lista de seleção com cadastro rápido (nome → endereço gerado). */
function PickOrCreate({ label, table, value, options, onChange, onCreated }: {
  label: string; table: "teams" | "championships"; value: string; options: { id: string; name: string }[];
  onChange: (id: string) => void; onCreated: () => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    const n = name.trim();
    if (!n) return;
    const { data, error } = await supabase!.from(table).insert({ name: n, slug: slugify(n), is_public: true }).select("id").single();
    if (error) return setErr(friendly(error.message));
    await onCreated();
    onChange((data as { id: string }).id);
    setAdding(false); setName(""); setErr(null);
  };
  return (
    <div className="pick">
      {!adding ? (
        <label>
          {label}
          <span className="pick-row">
            <select value={value} onChange={(e) => onChange(e.target.value)}>
              <option value="">—</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <button type="button" className="btn-quiet" onClick={() => setAdding(true)}>Cadastrar</button>
          </span>
        </label>
      ) : (
        <label>
          {label}: novo cadastro
          <span className="pick-row">
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void create(); } }} />
            <button type="button" className="btn" onClick={() => void create()}>Criar</button>
            <button type="button" className="btn-quiet" onClick={() => { setAdding(false); setErr(null); }}>Cancelar</button>
          </span>
          {err && <small className="error">{err}</small>}
        </label>
      )}
    </div>
  );
}

/** Botão de ação destrutiva em dois passos (sem caixas de diálogo do navegador). */
export function ConfirmButton({ label, confirm, onConfirm, disabled }: { label: string; confirm: string; onConfirm: () => void | Promise<void>; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={`btn-danger ${armed ? "is-armed" : ""}`} disabled={disabled} onClick={() => (armed ? void onConfirm() : setArmed(true))}>
      {armed ? confirm : label}
    </button>
  );
}

/** Galeria do evento com o mesmo gerenciador de fotos do "Gerenciar Site" (rascunho privado → publicar). */
function EventGallery({ ev, onCover }: { ev: EventRow; onCover: (id: string | null) => void }) {
  const cb = useRef(onCover);
  cb.current = onCover;
  // o adaptador só muda quando muda o evento ou a capa
  const adapter = useMemo(() => eventAdapter(ev, (id) => cb.current(id)), [ev.id, ev.title, ev.sport, ev.starts_at, ev.cover_media_id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <MediaLibrary adapter={adapter} title="Fotos do evento"
      help={ev.status === "published" ? "Fotos publicadas aparecem na página do evento. A primeira publicada pode virar a capa." : "O evento está como rascunho: as fotos publicadas aparecem quando o evento for publicado."} />
  );
}
