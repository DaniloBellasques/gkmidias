import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { friendly, supabase } from "../lib/sb";
import {
  createDraft, MEDIA_COLS, publish, removeMedia, repair, replace, statusOf, STATUS_LABEL, unpublish, viewUrls,
  type Media, type Section, type Status,
} from "../lib/media";
import { ConfirmButton } from "./EventForm";

/**
 * Gerenciador de fotos de uma seção do site.
 * Fluxo: enviar (vira rascunho privado) → ver a prévia e preencher os textos → "Publicar no site".
 * O site mostra só fotos publicadas; despublicar tira do site na hora e devolve o arquivo ao bucket privado.
 */
export interface Item { key: string; media: Media; sort: number; link?: Record<string, unknown> }
export interface Adapter {
  section: Section;
  folder: string;
  /** textos e ligações gravados ao enviar */
  meta?: Record<string, unknown>;
  load(): Promise<Item[]>;
  /** liga a foto recém-enviada à seção (slide da abertura, galeria do evento…) */
  attach?(m: Media, sort: number): Promise<void>;
  setSort(it: Item, sort: number): Promise<void>;
  /** gravado junto com a publicação */
  publishExtra?: Record<string, unknown>;
  afterPublish?(m: Media): Promise<void>;
  afterUnpublish?(m: Media): Promise<void>;
  /** enquadramento próprio da ligação (ex.: slide da abertura) */
  saveFocal?(it: Item, x: number, y: number): Promise<void>;
  /** remove a ligação; devolve true se a foto deve ser apagada de vez */
  detach?(it: Item): Promise<boolean>;
  /** ações próprias da seção (capa do evento, portfólio…) */
  actions?(it: Item, reload: () => Promise<void>): React.ReactNode;
  /** campos próprios da seção no editor */
  fields?(it: Item, reload: () => Promise<void>): React.ReactNode;
}

type Job = { id: number; name: string; stage: string; pct: number; error?: string; warn?: string };
let jobSeq = 0;

export function MediaLibrary({ adapter, title, help, categories = true }: { adapter: Adapter; title: string; help?: string; categories?: boolean }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [drag, setDrag] = useState(false);
  const [q, setQ] = useState("");
  const [fStatus, setFStatus] = useState<"" | Status>("");
  const [fCat, setFCat] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const busy = jobs.some((j) => !j.error && j.stage !== "Rascunho criado");

  const load = useCallback(async () => {
    try {
      const list = await adapter.load();
      setItems(list);
      setUrls(await viewUrls(list.map((i) => i.media)));
    } catch (e) {
      setError(friendly((e as Error).message));
    }
  }, [adapter]);
  useEffect(() => { void load(); }, [load]);

  async function upload(files: File[]) {
    if (!files.length) return;
    setError(null);
    const mine = files.map((f) => ({ id: ++jobSeq, name: f.name, stage: "Na fila", pct: 0 }));
    setJobs((j) => [...j.filter((x) => !x.error && x.stage !== "Rascunho criado"), ...mine]);
    const patch = (id: number, p: Partial<Job>) => setJobs((j) => j.map((x) => (x.id === id ? { ...x, ...p } : x)));
    let sort = Math.max(0, ...(items ?? []).map((i) => i.sort));
    // uma foto por vez: memória do navegador sob controle, mesmo no celular
    for (const [i, f] of files.entries()) {
      const id = mine[i].id;
      try {
        const { media, lowRes } = await createDraft(f, {
          section: adapter.section, folder: adapter.folder, meta: { ...adapter.meta, sort: ++sort },
          onStage: (s) => patch(id, { stage: s }), onProgress: (pct) => patch(id, { pct }),
        });
        await adapter.attach?.(media, sort);
        patch(id, { stage: "Rascunho criado", pct: 100, warn: lowRes ? "Foto pequena: no site ela aparece em tamanho menor." : undefined });
      } catch (e) {
        patch(id, { error: friendly((e as Error).message) });
      }
    }
    await load();
  }

  async function move(index: number, dir: -1 | 1) {
    const list = filtered;
    const a = list[index], b = list[index + dir];
    if (!a || !b) return;
    try {
      // troca as posições; posições iguais são renumeradas pela ordem atual
      const [sa, sb] = a.sort === b.sort ? [index + dir + 1, index + 1] : [b.sort, a.sort];
      await Promise.all([adapter.setSort(a, sa), adapter.setSort(b, sb)]);
    } catch (e) {
      setError(friendly((e as Error).message));
    }
    await load();
  }

  const cats = useMemo(() => [...new Set((items ?? []).map((i) => i.media.sport).filter(Boolean) as string[])].sort(), [items]);
  const filtered = useMemo(() => (items ?? []).filter((i) => {
    const m = i.media;
    if (fStatus && statusOf(m) !== fStatus) return false;
    if (fCat && m.sport !== fCat) return false;
    if (q) {
      const t = `${m.title ?? ""} ${m.caption ?? ""} ${m.alt} ${m.sport ?? ""}`.toLowerCase();
      if (!t.includes(q.toLowerCase())) return false;
    }
    return true;
  }), [items, fStatus, fCat, q]);
  const counts = useMemo(() => {
    const c: Record<Status, number> = { rascunho: 0, publicado: 0, despublicado: 0, erro: 0 };
    for (const i of items ?? []) c[statusOf(i.media)]++;
    return c;
  }, [items]);
  const current = items?.find((i) => i.key === open) ?? null;

  return (
    <div className="card media-lib">
      <div className="page-head">
        <h2>{title}</h2>
        {items && (
          <span className="muted">
            {counts.publicado} publicada{counts.publicado === 1 ? "" : "s"}
            {counts.rascunho ? ` · ${counts.rascunho} rascunho${counts.rascunho === 1 ? "" : "s"}` : ""}
            {counts.despublicado ? ` · ${counts.despublicado} despublicada${counts.despublicado === 1 ? "" : "s"}` : ""}
          </span>
        )}
      </div>
      {help && <p className="muted">{help}</p>}

      <div
        className={`drop ${drag ? "is-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void upload([...e.dataTransfer.files]); }}
      >
        <p><strong>Arraste as fotos para cá</strong> ou</p>
        <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Enviando…" : "Escolher fotos"}</button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden aria-label="Escolher fotos" onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <small className="muted">JPG, PNG ou WebP, até 40 MB. As fotos entram como rascunho: só aparecem no site depois de "Publicar no site".</small>
      </div>

      {jobs.length > 0 && (
        <ul className="jobs" aria-live="polite" aria-label="Envios">
          {jobs.map((j) => (
            <li key={j.id} className={`job ${j.error ? "is-erro" : j.stage === "Rascunho criado" ? "is-ok" : "is-enviando"}`}>
              <span className="job-name">{j.name}</span>
              {j.error ? <span>{j.error}</span> : (
                <span className="job-state">
                  {j.stage}{j.stage === "Enviando" ? ` ${j.pct}%` : ""}
                  {!j.error && j.stage !== "Rascunho criado" && <progress max={100} value={j.pct} aria-label={`Progresso de ${j.name}`} />}
                  {j.warn && <small className="warn"> {j.warn}</small>}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {items && items.length > 0 && (
        <div className="lib-filters" role="search">
          <label>Pesquisar<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título, legenda, modalidade" /></label>
          <label>Situação
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value as Status | "")}>
              <option value="">Todas</option>
              {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          {categories && cats.length > 0 && (
            <label>Categoria
              <select value={fCat} onChange={(e) => setFCat(e.target.value)}>
                <option value="">Todas</option>
                {cats.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {items && items.length === 0 && <p className="muted">Nenhuma foto ainda.</p>}
      {items && items.length > 0 && filtered.length === 0 && <p className="muted">Nenhuma foto com esses filtros.</p>}
      {filtered.length > 0 && (
        <ul className="lib-grid">
          {filtered.map((it, i) => {
            const st = statusOf(it.media);
            return (
              <li key={it.key} className={`lib-item is-${st}`}>
                <button type="button" className="lib-thumb" onClick={() => setOpen(it.key)} aria-label={`Editar ${it.media.title || it.media.alt}`}>
                  {urls[it.media.id] ? (
                    <img src={urls[it.media.id]} alt="" loading="lazy" style={{ objectPosition: `${it.media.focal_x * 100}% ${it.media.focal_y * 100}%` }} />
                  ) : <span className="muted">Sem prévia</span>}
                  <span className={`badge badge-${st}`}>{STATUS_LABEL[st]}</span>
                  {it.media.featured && <span className="badge badge-star" title="Destaque">Destaque</span>}
                </button>
                <p className="lib-title">{it.media.title || it.media.caption || it.media.alt}</p>
                <div className="lib-row">
                  <button type="button" className="icon" aria-label="Mover para antes" disabled={i === 0 || !!fStatus || !!fCat || !!q} onClick={() => void move(i, -1)}>‹</button>
                  <button type="button" className="icon" aria-label="Mover para depois" disabled={i === filtered.length - 1 || !!fStatus || !!fCat || !!q} onClick={() => void move(i, 1)}>›</button>
                  <button type="button" className="mini" onClick={() => setOpen(it.key)}>Editar</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {current && (
        <Editor key={current.key} it={current} adapter={adapter} url={urls[current.media.id]} cats={cats} categories={categories}
          onClose={() => setOpen(null)} reload={load} />
      )}
    </div>
  );
}

/** Editor de uma foto: prévia, enquadramento, textos e publicação. */
function Editor({ it, adapter, url, cats, categories, onClose, reload }: {
  it: Item; adapter: Adapter; url?: string; cats: string[]; categories: boolean; onClose: () => void; reload: () => Promise<void>;
}) {
  const m = it.media;
  const st = statusOf(m);
  const [v, setV] = useState({ title: m.title ?? "", caption: m.caption ?? "", alt: m.alt, sport: m.sport ?? "", featured: m.featured });
  const [focal, setFocal] = useState<[number, number]>([Number(it.link?.focal_x ?? m.focal_x), Number(it.link?.focal_y ?? m.focal_y)]);
  const [authorized, setAuthorized] = useState(st === "publicado");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    addEventListener("keydown", esc);
    return () => { removeEventListener("keydown", esc); back?.focus?.(); };
  }, []);

  async function run(label: string, fn: () => Promise<string>) {
    setBusy(label); setMsg(null);
    try {
      const t = await fn();
      await reload();
      setMsg({ ok: true, t });
    } catch (e) {
      setMsg({ ok: false, t: friendly((e as Error).message) });
      await reload();
    } finally {
      setBusy(null);
    }
  }
  const fields = () => ({ title: v.title.trim() || null, caption: v.caption.trim() || null, alt: v.alt.trim(), sport: v.sport.trim() || null, featured: v.featured });
  async function saveTexts() {
    if (v.alt.trim().length < 3) throw new Error("Descreva a foto no texto alternativo (para quem usa leitor de tela).");
    const { error } = await supabase!.from("media_assets").update({ ...fields(), focal_x: focal[0], focal_y: focal[1] }).eq("id", m.id);
    if (error) throw new Error(error.message);
    if (adapter.saveFocal) await adapter.saveFocal(it, focal[0], focal[1]);
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ed-title" tabIndex={-1} ref={dialog}>
        <div className="page-head">
          <h2 id="ed-title">Editar foto <span className={`badge badge-${st}`}>{busy ?? STATUS_LABEL[st]}</span></h2>
          <button type="button" className="btn-quiet" onClick={onClose}>Fechar</button>
        </div>
        <div className="editor">
          <div>
            <div
              className="focal"
              role="button"
              tabIndex={0}
              aria-label="Clique no ponto da foto que nunca pode ser cortado (rosto, bola)"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setFocal([Math.round(((e.clientX - r.left) / r.width) * 100) / 100, Math.round(((e.clientY - r.top) / r.height) * 100) / 100]);
              }}
              onKeyDown={(e) => {
                const d: Record<string, [number, number]> = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] };
                if (d[e.key]) { e.preventDefault(); setFocal(([x, y]) => [Math.min(1, Math.max(0, x + d[e.key][0])), Math.min(1, Math.max(0, y + d[e.key][1]))]); }
              }}
            >
              {url ? <img src={url} alt={v.alt} /> : <span className="muted">Sem prévia</span>}
              <span className="focal-dot" style={{ left: `${focal[0] * 100}%`, top: `${focal[1] * 100}%` }} aria-hidden="true" />
            </div>
            <p className="muted small">Prévia {st === "publicado" ? "do arquivo publicado" : "privada (só a equipe vê)"}. Clique no ponto principal da foto: o site nunca corta esse ponto. {m.width && m.height ? `${m.width} × ${m.height} px.` : ""}</p>
            <div className="crop-preview" aria-label="Como fica nos cortes do site">
              {url && ["16 / 9", "4 / 5", "1 / 1"].map((r) => (
                <span key={r} style={{ aspectRatio: r }}><img src={url} alt="" style={{ objectPosition: `${focal[0] * 100}% ${focal[1] * 100}%` }} /></span>
              ))}
            </div>
          </div>

          <form className="form" onSubmit={(e) => { e.preventDefault(); void run("Salvando", async () => { await saveTexts(); return "Alterações salvas."; }); }}>
            <fieldset disabled={!!busy}>
              <label className="span2">Título<input value={v.title} maxLength={120} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Ex.: Final da Copa ABC" /></label>
              <label className="span2">Descrição (legenda no site)<input value={v.caption} maxLength={160} onChange={(e) => setV({ ...v, caption: e.target.value })} /></label>
              <label className="span2">Texto alternativo (o que aparece na foto)<input value={v.alt} maxLength={200} required onChange={(e) => setV({ ...v, alt: e.target.value })} placeholder="Ex.: goleiro de uniforme vermelho defendendo um chute" /></label>
              {categories && (
                <label>Categoria / modalidade
                  <input value={v.sport} list="cats" maxLength={40} onChange={(e) => setV({ ...v, sport: e.target.value })} placeholder="Futsal, Futebol, Artes…" />
                  <datalist id="cats">{[...new Set([...cats, "Futebol", "Futsal", "Beach tennis", "Artes", "Eventos"])].map((c) => <option key={c} value={c} />)}</datalist>
                </label>
              )}
              <label className="check"><input type="checkbox" checked={v.featured} onChange={(e) => setV({ ...v, featured: e.target.checked })} /><span>Foto de destaque</span></label>
              {adapter.fields?.(it, reload)}
              <div className="actions span2"><button type="submit" className="btn">Salvar alterações</button></div>
            </fieldset>
          </form>
        </div>

        <div className="publish-box">
          {st !== "publicado" && (
            <label className="check">
              <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} />
              <span>Confirmo que as pessoas na foto autorizaram o uso de imagem (os responsáveis, no caso de menores).</span>
            </label>
          )}
          <div className="actions">
            {st === "publicado" ? (
              <button type="button" className="btn-quiet" disabled={!!busy} onClick={() => void run("Despublicando", async () => { await unpublish(m); await adapter.afterUnpublish?.(m); return "Foto despublicada: já saiu do site."; })}>Despublicar</button>
            ) : st === "erro" ? (
              <button type="button" className="btn" disabled={!!busy} onClick={() => void run("Corrigindo", async () => { await repair(m); return "Foto corrigida: está fora do site, no bucket privado."; })}>Corrigir (tirar do site)</button>
            ) : (
              <button type="button" className="btn" disabled={!!busy || !authorized} onClick={() => void run("Publicando", async () => { await saveTexts(); await publish(m, adapter.publishExtra); await adapter.afterPublish?.(m); return "Publicada. Já aparece no site para quem abrir ou recarregar a página."; })}>Publicar no site</button>
            )}
            <button type="button" className="btn-quiet" disabled={!!busy} onClick={() => file.current?.click()}>Substituir foto</button>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Escolher a foto nova" onChange={(e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (f) void run("Enviando", async () => { const r = await replace(m, f); return r.lowRes ? "Foto substituída. Ela é pequena e aparece em tamanho menor no site." : "Foto substituída."; });
            }} />
            {adapter.actions?.(it, reload)}
            <ConfirmButton label="Excluir" confirm="Confirmar exclusão" disabled={!!busy} onConfirm={() => void run("Excluindo", async () => {
              const del = adapter.detach ? await adapter.detach(it) : true;
              if (del) await removeMedia(m);
              onClose();
              return "Foto excluída.";
            })} />
          </div>
          {msg && <p className={msg.ok ? "ok" : "error"} role={msg.ok ? "status" : "alert"}>{msg.t}</p>}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ seções
const asItems = (rows: Media[]): Item[] => rows.map((m) => ({ key: m.id, media: m, sort: m.sort }));
const sortMedia = async (it: Item, sort: number) => {
  const { error } = await supabase!.from("media_assets").update({ sort }).eq("id", it.media.id);
  if (error) throw new Error(error.message);
};

/** Portfólio da página inicial: fotos enviadas aqui e fotos de eventos marcadas "no portfólio". */
export const portfolioAdapter: Adapter = {
  section: "portfolio",
  folder: "portfolio",
  meta: { in_portfolio: true },
  publishExtra: { in_portfolio: true },
  async load() {
    const { data, error } = await supabase!.from("media_assets").select(MEDIA_COLS).or("section.eq.portfolio,in_portfolio.eq.true").order("sort").order("created_at");
    if (error) throw new Error(error.message);
    return asItems((data ?? []) as unknown as Media[]);
  },
  setSort: sortMedia,
  // foto de evento no portfólio: sai só do portfólio, continua na galeria
  async detach(it) {
    if (it.media.section === "portfolio") return true;
    const { error } = await supabase!.from("media_assets").update({ in_portfolio: false }).eq("id", it.media.id);
    if (error) throw new Error(error.message);
    return false;
  },
};

type SlideRow = { id: string; headline: string; subline: string | null; focal_x: number; focal_y: number; active: boolean; sort: number; media: Media | null };
/** Abertura da página inicial (fotos que alternam no topo). */
export const heroAdapter: Adapter = {
  section: "home",
  folder: "home",
  async load() {
    const { data, error } = await supabase!.from("hero_slides").select(`id, headline, subline, focal_x, focal_y, active, sort, media:media_assets(${MEDIA_COLS})`).order("sort");
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as SlideRow[]).filter((s) => s.media).map((s) => ({
      key: s.id, sort: s.sort, media: { ...s.media!, focal_x: s.focal_x, focal_y: s.focal_y }, link: { id: s.id, subline: s.subline, focal_x: s.focal_x, focal_y: s.focal_y, active: s.active },
    }));
  },
  async attach(m, sort) {
    const { error } = await supabase!.from("hero_slides").insert({ media_id: m.id, headline: "Foto da abertura", sort, focal_x: 0.5, focal_y: 0.3 });
    if (error) throw new Error(error.message);
  },
  async setSort(it, sort) {
    const { error } = await supabase!.from("hero_slides").update({ sort }).eq("id", it.key);
    if (error) throw new Error(error.message);
  },
  async saveFocal(it, x, y) {
    const { error } = await supabase!.from("hero_slides").update({ focal_x: x, focal_y: y }).eq("id", it.key);
    if (error) throw new Error(error.message);
  },
  async detach(it) {
    const { error } = await supabase!.from("hero_slides").delete().eq("id", it.key);
    if (error) throw new Error(error.message);
    // foto da pasta do site também pode estar na equipe: só sai da abertura
    return !it.media.storage_path.startsWith("/") && it.media.section === "home";
  },
  fields(it, reload) {
    return <SlideCaption key={it.key} id={it.key} value={String(it.link?.subline ?? "")} reload={reload} />;
  },
};

function SlideCaption({ id, value, reload }: { id: string; value: string; reload: () => Promise<void> }) {
  const [v, setV] = useState(value);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <label className="span2">Legenda sobre a foto da abertura
      <span className="inline">
        <input value={v} maxLength={80} onChange={(e) => setV(e.target.value)} placeholder="Ex.: Kaique, fundador da GK Mídias" />
        <button type="button" className="mini" onClick={async () => {
          const { error } = await supabase!.from("hero_slides").update({ subline: v.trim() || null }).eq("id", id);
          setMsg(error ? friendly(error.message) : "Legenda salva.");
          if (!error) await reload();
        }}>Salvar legenda</button>
      </span>
      {msg && <small role="status">{msg}</small>}
    </label>
  );
}

type GalleryRow = { sort: number; media: Media | null };
/** Galeria de um evento publicado no site. */
export function eventAdapter(event: { id: string; title: string; sport: string | null; starts_at: string; cover_media_id: string | null }, onCover: (id: string | null) => void): Adapter {
  const setCover = async (id: string | null) => {
    const { error } = await supabase!.from("public_events").update({ cover_media_id: id }).eq("id", event.id);
    if (error) throw new Error(error.message);
    onCover(id);
  };
  return {
    section: "galeria",
    folder: `eventos/${event.id}`,
    meta: { alt: `Foto do jogo ${event.title}`, sport: event.sport, event_label: event.title, event_date: event.starts_at.slice(0, 10) },
    async load() {
      const { data, error } = await supabase!.from("event_media").select(`sort, media:media_assets(${MEDIA_COLS})`).eq("event_id", event.id).order("sort");
      if (error) throw new Error(error.message);
      return ((data ?? []) as unknown as GalleryRow[]).filter((r) => r.media).map((r) => ({ key: r.media!.id, media: r.media!, sort: r.sort }));
    },
    async attach(m, sort) {
      const { error } = await supabase!.from("event_media").insert({ event_id: event.id, media_id: m.id, sort });
      if (error) throw new Error(error.message);
    },
    async setSort(it, sort) {
      const { error } = await supabase!.from("event_media").update({ sort }).eq("event_id", event.id).eq("media_id", it.media.id);
      if (error) throw new Error(error.message);
    },
    // primeira foto publicada vira a capa; capa despublicada sai da capa
    async afterPublish(m) { if (!event.cover_media_id) await setCover(m.id); },
    async afterUnpublish(m) { if (event.cover_media_id === m.id) await setCover(null); },
    async detach(it) {
      if (event.cover_media_id === it.media.id) await setCover(null);
      const own = it.media.storage_path.startsWith(`eventos/${event.id}/`);
      if (!own) {
        const { error } = await supabase!.from("event_media").delete().eq("event_id", event.id).eq("media_id", it.media.id);
        if (error) throw new Error(error.message);
      }
      return own; // foto enviada nesta galeria: apaga de vez (a ligação sai junto)
    },
    actions(it, reload) {
      if (statusOf(it.media) !== "publicado") return null;
      const isCover = event.cover_media_id === it.media.id;
      return (
        <>
          <button type="button" className="mini" disabled={isCover} onClick={async () => { await setCover(it.media.id); await reload(); }}>{isCover ? "É a capa" : "Usar como capa"}</button>
          <button type="button" className="mini" aria-pressed={it.media.in_portfolio} onClick={async () => {
            await supabase!.from("media_assets").update({ in_portfolio: !it.media.in_portfolio }).eq("id", it.media.id);
            await reload();
          }}>{it.media.in_portfolio ? "No portfólio ✓" : "Pôr no portfólio"}</button>
        </>
      );
    },
  };
}
