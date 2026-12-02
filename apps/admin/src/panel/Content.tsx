import { useCallback, useEffect, useRef, useState } from "react";
import { BUCKET, friendly, publicUrl, SITE_URL, supabase } from "../lib/sb";
import { allPaths, uploadPhoto } from "../lib/images";
import { ConfirmButton } from "./EventForm";
import { useRole } from "./Panel";

/** Textos padrão do site (os mesmos de apps/site/src/content.ts). Vazio no banco = vale o padrão. */
const TEXTS: { key: string; label: string; def: string; long?: boolean }[] = [
  { key: "hero_title", label: "Título da abertura", def: "Mais que fotografias. Histórias que o esporte escreve." },
  { key: "hero_subtitle", label: "Texto da abertura", def: "Transformamos a intensidade de cada partida em registros que eternizam a emoção, a dedicação e a essência de cada atleta.", long: true },
  { key: "team_title", label: "Título da equipe", def: "Quem está por trás das lentes" },
  { key: "team_intro", label: "Texto da equipe", def: "Cada partida carrega uma história. Nosso objetivo é transformar esses momentos em registros que transmitam emoção, dedicação e a essência de cada atleta.", long: true },
  { key: "closing_title", label: "Título da chamada final", def: "Sua próxima partida merece ser eternizada." },
  { key: "closing_subtitle", label: "Texto da chamada final", def: "Escolha o serviço, informe o local e receba o orçamento na hora.", long: true },
];

type Media = { id: string; storage_path: string; alt: string; variants: number[] | null; width: number | null; height: number | null };
type Member = { id: string; name: string; role_label: string | null; bio: string | null; instagram: string | null; active: boolean; sort: number; photo: Media | null };
type Slide = { id: string; headline: string; subline: string | null; focal_x: number; focal_y: number; active: boolean; sort: number; media: Media | null };

// fotos com caminho "/fotos/..." ficam na pasta do site, não no Storage
const img = (m: Media | null) => (m ? (m.storage_path.startsWith("/") ? `${SITE_URL}${m.storage_path}` : publicUrl(m.storage_path)) : undefined);

export function Content() {
  const owner = useRole() === "owner";
  return (
    <section>
      <div className="page-head"><h1>Conteúdo do site</h1></div>
      <p className="muted">O que for salvo aqui aparece no site na próxima visita, sem mexer no código.</p>
      <Texts owner={owner} />
      <Team owner={owner} />
      <HeroSlides />
      <PortfolioUpload />
    </section>
  );
}

function Texts({ owner }: { owner: boolean }) {
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => {
    void supabase!.from("site_texts").select("key, value").then(({ data }) => setV(Object.fromEntries((data ?? []).map((r: { key: string; value: string }) => [r.key, r.value]))));
  }, []);
  async function save() {
    setMsg(null);
    const rows = TEXTS.filter((t) => (v[t.key] ?? "").trim()).map((t) => ({ key: t.key, value: v[t.key].trim() }));
    const empty = TEXTS.filter((t) => !(v[t.key] ?? "").trim()).map((t) => t.key);
    if (rows.some((r) => r.value.length > 400)) return setMsg({ ok: false, t: "Cada texto pode ter até 400 caracteres." });
    const a = rows.length ? await supabase!.from("site_texts").upsert(rows) : { error: null };
    const b = empty.length ? await supabase!.from("site_texts").delete().in("key", empty) : { error: null };
    const err = a.error ?? b.error;
    setMsg(err ? { ok: false, t: friendly(err.message) } : { ok: true, t: "Textos salvos. Campos vazios voltam ao texto padrão." });
  }
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <fieldset disabled={!owner}>
        <legend>Textos da página inicial</legend>
        {!owner && <p className="muted span2">Só o responsável altera os textos.</p>}
        {TEXTS.map((t) => (
          <label key={t.key} className={t.long ? "span2" : ""}>
            {t.label}
            {t.long ? (
              <textarea rows={2} maxLength={400} value={v[t.key] ?? ""} placeholder={t.def} onChange={(e) => setV({ ...v, [t.key]: e.target.value })} />
            ) : (
              <input maxLength={400} value={v[t.key] ?? ""} placeholder={t.def} onChange={(e) => setV({ ...v, [t.key]: e.target.value })} />
            )}
          </label>
        ))}
        {msg && <p className={`${msg.ok ? "ok" : "error"} span2`} role="status">{msg.t}</p>}
        {owner && <div className="actions span2"><button type="submit" className="btn">Salvar textos</button></div>}
      </fieldset>
    </form>
  );
}

function Team({ owner }: { owner: boolean }) {
  const [list, setList] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("team_members").select("id, name, role_label, bio, instagram, active, sort, photo:media_assets(id, storage_path, alt, variants, width, height)").order("sort");
    if (error) return setError(friendly(error.message));
    setList((data ?? []) as unknown as Member[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add() {
    const { error } = await supabase!.from("team_members").insert({ name: "Novo integrante", sort: (list?.length ?? 0) + 1, active: false });
    if (error) return setError(friendly(error.message));
    await load();
  }

  return (
    <div className="card">
      <div className="page-head">
        <h2>Equipe ("Quem está por trás das lentes")</h2>
        {owner && <button type="button" className="btn-quiet" onClick={() => void add()}>Adicionar integrante</button>}
      </div>
      {!owner && <p className="muted">Só o responsável altera a equipe.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="team-admin">
        {(list ?? []).map((m) => <MemberForm key={m.id} m={m} owner={owner} onChange={load} />)}
      </ul>
    </div>
  );
}

function MemberForm({ m, owner, onChange }: { m: Member; owner: boolean; onChange: () => Promise<void> }) {
  const [v, setV] = useState({ name: m.name, role_label: m.role_label ?? "", bio: m.bio ?? "", instagram: m.instagram ?? "", active: m.active, sort: m.sort });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  async function save() {
    if (v.name.trim().length < 2) return setMsg({ ok: false, t: "Informe o nome." });
    if (v.instagram && !/^@?[A-Za-z0-9._]{1,30}$/.test(v.instagram.trim())) return setMsg({ ok: false, t: "Instagram inválido." });
    setBusy(true);
    const { error } = await supabase!.from("team_members").update({
      name: v.name.trim(), role_label: v.role_label.trim() || null, bio: v.bio.trim() || null,
      instagram: v.instagram.trim().replace(/^@/, "") || null, active: v.active, sort: v.sort,
    }).eq("id", m.id);
    setBusy(false);
    setMsg(error ? { ok: false, t: friendly(error.message) } : { ok: true, t: "Salvo." });
    if (!error) await onChange();
  }
  async function photo(f: File | undefined) {
    if (!f) return;
    setBusy(true); setMsg(null);
    try {
      const { id } = await uploadPhoto(f, "equipe", { alt: `${v.name}, da equipe GK Mídias`, is_public: true });
      const { error } = await supabase!.from("team_members").update({ photo_media_id: id }).eq("id", m.id);
      if (error) throw new Error(error.message);
      setMsg({ ok: true, t: "Foto trocada." });
      await onChange();
    } catch (e) {
      setMsg({ ok: false, t: friendly((e as Error).message) });
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    const { error } = await supabase!.from("team_members").delete().eq("id", m.id);
    if (error) return setMsg({ ok: false, t: friendly(error.message) });
    await onChange();
  }

  return (
    <li className="team-admin-item">
      <div className="team-admin-photo">{m.photo ? <img src={img(m.photo)} alt={m.photo.alt} /> : <span className="muted">Sem foto</span>}</div>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset disabled={!owner || busy}>
          <label>Nome<input value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
          <label>Função (só a confirmada)<input value={v.role_label} maxLength={80} onChange={(e) => setV({ ...v, role_label: e.target.value })} placeholder="Equipe GK Mídias" /></label>
          <label className="span2">Texto<textarea rows={3} maxLength={600} value={v.bio} onChange={(e) => setV({ ...v, bio: e.target.value })} /></label>
          <label>Instagram (opcional)<input value={v.instagram} onChange={(e) => setV({ ...v, instagram: e.target.value })} placeholder="@usuario" /></label>
          <label>Ordem<input type="number" min={0} max={99} value={v.sort} onChange={(e) => setV({ ...v, sort: Number(e.target.value) || 0 })} /></label>
          <label className="check span2"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /><span>Mostrar no site</span></label>
          {msg && <p className={`${msg.ok ? "ok" : "error"} span2`} role="status">{msg.t}</p>}
          {owner && (
            <div className="actions span2">
              <button type="submit" className="btn">Salvar</button>
              <button type="button" className="btn-quiet" onClick={() => file.current?.click()}>Trocar foto</button>
              <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} />
              <ConfirmButton label="Remover" confirm="Confirmar remoção" onConfirm={remove} />
            </div>
          )}
        </fieldset>
      </form>
    </li>
  );
}

function HeroSlides() {
  const [list, setList] = useState<Slide[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("hero_slides").select("id, headline, subline, focal_x, focal_y, active, sort, media:media_assets(id, storage_path, alt, variants, width, height)").order("sort");
    if (error) return setError(friendly(error.message));
    setList((data ?? []) as unknown as Slide[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add(f: File | undefined) {
    if (!f) return;
    setBusy(true); setError(null);
    try {
      const { id } = await uploadPhoto(f, "home", { alt: "Foto da abertura do site da GK Mídias", is_public: true });
      const { error } = await supabase!.from("hero_slides").insert({ media_id: id, headline: "Nova foto da abertura", subline: null, sort: (list?.length ?? 0) + 1 });
      if (error) throw new Error(error.message);
      await load();
    } catch (e) {
      setError(friendly((e as Error).message));
    } finally {
      setBusy(false);
    }
  }
  async function update(s: Slide, patch: Partial<Slide>) {
    const { error } = await supabase!.from("hero_slides").update(patch).eq("id", s.id);
    if (error) return setError(friendly(error.message));
    await load();
  }
  async function remove(s: Slide) {
    const { error } = await supabase!.from("hero_slides").delete().eq("id", s.id);
    if (error) return setError(friendly(error.message));
    if (s.media && !s.media.storage_path.startsWith("/")) {
      await supabase!.from("media_assets").delete().eq("id", s.media.id);
      await supabase!.storage.from(BUCKET).remove(allPaths(s.media.storage_path, s.media.variants ?? []));
    }
    await load();
  }

  return (
    <div className="card">
      <h2>Fotos da abertura</h2>
      <p className="muted">
        Enquanto não houver foto cadastrada aqui, o site usa as fotos da pasta do projeto. Prefira fotos com pelo menos 1600 px de largura;
        o ponto de foco define o que nunca é cortado (rosto, bola).
      </p>
      <label className="check"><input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} /><span>Confirmo que as pessoas na foto autorizaram o uso de imagem.</span></label>
      <div className="actions">
        <button type="button" className="btn" disabled={busy || !authorized} onClick={() => file.current?.click()}>{busy ? "Enviando…" : "Enviar foto"}</button>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {list && list.length > 0 && (
        <ul className="thumbs">
          {list.map((s) => (
            <li key={s.id} className={`thumb ${s.active ? "" : "is-hidden"}`}>
              <img src={img(s.media)} alt={s.media?.alt ?? ""} style={{ objectPosition: `${s.focal_x * 100}% ${s.focal_y * 100}%` }} />
              <div className="slide-fields">
                <label>Legenda<input defaultValue={s.subline ?? ""} maxLength={80} onBlur={(e) => e.target.value !== (s.subline ?? "") && void update(s, { subline: e.target.value.trim() || null })} /></label>
                <label>Foco vertical<input type="range" min={0} max={1} step={0.05} defaultValue={s.focal_y} onChange={(e) => void update(s, { focal_y: Number(e.target.value) })} /></label>
              </div>
              <span className="thumb-actions">
                <button type="button" className="mini" onClick={() => void update(s, { active: !s.active })}>{s.active ? "Ocultar" : "Mostrar"}</button>
                <ConfirmButton label="Remover" confirm="Confirmar" onConfirm={() => remove(s)} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PortfolioUpload() {
  const [items, setItems] = useState<(Media & { caption: string | null; sport: string | null })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [meta, setMeta] = useState({ caption: "", sport: "" });
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("media_assets").select("id, storage_path, alt, variants, width, height, caption, sport").eq("in_portfolio", true).order("sort");
    if (error) return setError(friendly(error.message));
    setItems((data ?? []) as never);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function add(files: File[]) {
    setBusy(true); setError(null);
    try {
      for (const f of files) {
        await uploadPhoto(f, "portfolio", {
          alt: meta.caption.trim() || "Foto do portfólio da GK Mídias", caption: meta.caption.trim() || null, sport: meta.sport.trim() || null,
          is_public: true, in_portfolio: true,
        });
      }
      await load();
    } catch (e) {
      setError(friendly((e as Error).message));
    } finally {
      setBusy(false);
    }
  }
  async function out(m: Media) {
    const { error } = await supabase!.from("media_assets").update({ in_portfolio: false }).eq("id", m.id);
    if (error) return setError(friendly(error.message));
    await load();
  }

  return (
    <div className="card">
      <h2>Portfólio da página inicial</h2>
      <p className="muted">Fotos enviadas aqui ou marcadas com "Pôr no portfólio" na galeria de um evento. Fotos com menos de 1200 px aparecem em tamanho menor.</p>
      <div className="form-row">
        <label>Legenda<input value={meta.caption} onChange={(e) => setMeta({ ...meta, caption: e.target.value })} placeholder="Ex.: Final da Copa ABC" /></label>
        <label>Modalidade<input value={meta.sport} onChange={(e) => setMeta({ ...meta, sport: e.target.value })} placeholder="Futsal" list="sports-p" /></label>
        <datalist id="sports-p"><option value="Futebol" /><option value="Futsal" /><option value="Beach tennis" /><option value="Artes" /><option value="Eventos" /></datalist>
      </div>
      <label className="check"><input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} /><span>Confirmo que as pessoas nas fotos autorizaram o uso de imagem (os responsáveis, no caso de menores).</span></label>
      <div className="actions">
        <button type="button" className="btn" disabled={busy || !authorized} onClick={() => file.current?.click()}>{busy ? "Enviando…" : "Enviar fotos"}</button>
        <input ref={file} type="file" multiple accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {items && items.length === 0 && <p className="muted">Nenhuma foto no portfólio pelo Studio: o site usa as fotos da pasta do projeto.</p>}
      {items && items.length > 0 && (
        <ul className="thumbs">
          {items.map((m) => (
            <li key={m.id} className="thumb">
              <img src={img(m)} alt={m.alt} />
              <span className="thumb-actions"><span className="muted">{m.caption ?? m.sport ?? ""}</span><button type="button" className="mini" onClick={() => void out(m)}>Tirar do portfólio</button></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
