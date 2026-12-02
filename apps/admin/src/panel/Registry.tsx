import { useCallback, useEffect, useState } from "react";
import { friendly, SITE_URL, supabase } from "../lib/sb";
import { isSlug, slugify } from "../lib/slug";
import { ConfirmButton } from "./EventForm";

type Field = { key: string; label: string; placeholder?: string; wide?: boolean; textarea?: boolean };
type Config = { table: "teams" | "championships"; title: string; singular: string; newLabel: string; route: string; fields: Field[]; empty: string };
type Row = Record<string, string | boolean | null> & { id: string; slug: string; name: string; is_public: boolean };

export const TEAM_CONFIG: Config = {
  table: "teams", title: "Equipes", singular: "equipe", newLabel: "Nova equipe", route: "equipes",
  empty: "Nenhuma equipe cadastrada. Você também pode cadastrar direto na tela do evento.",
  fields: [
    { key: "name", label: "Nome", placeholder: "EC Água Santa" },
    { key: "short_name", label: "Nome curto", placeholder: "Água Santa" },
    { key: "sport", label: "Modalidade", placeholder: "Futsal" },
    { key: "city", label: "Cidade" },
    { key: "instagram", label: "Instagram", placeholder: "@equipe" },
    { key: "description", label: "Descrição", wide: true, textarea: true },
  ],
};
export const CHAMP_CONFIG: Config = {
  table: "championships", title: "Campeonatos", singular: "campeonato", newLabel: "Novo campeonato", route: "campeonatos",
  empty: "Nenhum campeonato cadastrado. Você também pode cadastrar direto na tela do evento.",
  fields: [
    { key: "name", label: "Nome", placeholder: "Copa ABC" },
    { key: "season", label: "Temporada", placeholder: "2026" },
    { key: "sport", label: "Modalidade", placeholder: "Futsal" },
    { key: "organizer", label: "Organizador" },
    { key: "description", label: "Descrição", wide: true, textarea: true },
  ],
};

/** Cadastro simples de equipes ou campeonatos: lista à esquerda, formulário à direita. */
export function Registry({ config }: { config: Config }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase!.from(config.table).select("*").order("name");
    if (error) return setError(friendly(error.message));
    setRows((data ?? []) as Row[]);
  }, [config.table]);
  useEffect(() => { void load(); }, [load]);

  return (
    <section>
      <div className="page-head">
        <h1>{config.title}</h1>
        <button type="button" className="btn" onClick={() => setEditing("new")}>{config.newLabel}</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="registry">
        <div>
          {!rows && !error && <p className="muted">Carregando…</p>}
          {rows?.length === 0 && <div className="empty"><p>{config.empty}</p></div>}
          {rows && rows.length > 0 && (
            <ul className="reg-list">
              {rows.map((r) => (
                <li key={r.id}>
                  <button type="button" className={`reg-item ${editing !== "new" && editing?.id === r.id ? "is-on" : ""}`} onClick={() => setEditing(r)}>
                    <span>{r.name}{config.table === "championships" && r.season ? ` ${r.season}` : ""}</span>
                    {!r.is_public && <span className="tag">Oculto</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {editing && (
          <RegistryForm
            key={editing === "new" ? "new" : editing.id}
            config={config}
            row={editing === "new" ? null : editing}
            onDone={async () => { setEditing(null); await load(); }}
          />
        )}
      </div>
    </section>
  );
}

function RegistryForm({ config, row, onDone }: { config: Config; row: Row | null; onDone: () => Promise<void> }) {
  const [v, setV] = useState<Record<string, string>>(() =>
    Object.fromEntries(config.fields.map((f) => [f.key, (row?.[f.key] as string | null) ?? ""])),
  );
  const [slug, setSlug] = useState(row?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!row);
  const [isPublic, setIsPublic] = useState(row?.is_public ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!v.name?.trim()) return setError("Informe o nome.");
    if (!isSlug(slug)) return setError("Endereço inválido: use letras minúsculas, números e hífens.");
    setBusy(true); setError(null);
    const data = { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim() === "" ? null : x.trim()])), slug, is_public: isPublic };
    const r = row ? await supabase!.from(config.table).update(data).eq("id", row.id) : await supabase!.from(config.table).insert(data);
    setBusy(false);
    if (r.error) return setError(friendly(r.error.message));
    await onDone();
  };
  const remove = async () => {
    if (!row) return;
    setBusy(true);
    const r = await supabase!.from(config.table).delete().eq("id", row.id);
    setBusy(false);
    if (r.error) return setError(friendly(r.error.message));
    await onDone();
  };

  return (
    <form className="form reg-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <h2>{row ? row.name : config.newLabel}</h2>
      {config.fields.map((f) => (
        <label key={f.key} className={f.wide ? "span2" : ""}>
          {f.label}
          {f.textarea ? (
            <textarea rows={3} value={v[f.key]} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
          ) : (
            <input
              value={v[f.key]}
              placeholder={f.placeholder}
              required={f.key === "name"}
              onChange={(e) => {
                const next = { ...v, [f.key]: e.target.value };
                setV(next);
                if (!slugTouched && (f.key === "name" || f.key === "season")) setSlug(slugify(`${next.name ?? ""} ${next.season ?? ""}`));
              }}
            />
          )}
        </label>
      ))}
      <label className="span2">
        Endereço da página
        <span className="prefix-input"><span>/{config.route}/</span>
          <input value={slug} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase()); }} />
        </span>
      </label>
      <label className="check span2">
        <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
        <span>Mostrar no site{row?.is_public && SITE_URL && <> — <a href={`${SITE_URL}/${config.route}/${row.slug}`} target="_blank" rel="noopener noreferrer">ver página</a></>}</span>
      </label>
      {error && <p className="error span2" role="alert">{error}</p>}
      <div className="actions span2">
        <button type="submit" className="btn" disabled={busy}>Salvar</button>
        <button type="button" className="btn-quiet" onClick={() => void onDone()}>Cancelar</button>
        {row && <ConfirmButton label="Excluir" confirm="Confirmar exclusão" disabled={busy} onConfirm={remove} />}
      </div>
      {row && <p className="muted span2">Excluir não apaga os eventos: eles só deixam de mostrar esta {config.singular}.</p>}
    </form>
  );
}
