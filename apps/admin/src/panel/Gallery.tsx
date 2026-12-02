import { useCallback, useEffect, useRef, useState } from "react";
import { BUCKET, friendly, publicUrl, supabase, type EventRow, type GalleryItem } from "../lib/sb";
import { allPaths, uploadPhoto } from "../lib/images";
import { ConfirmButton } from "./EventForm";

type Job = { name: string; state: "fila" | "enviando" | "ok" | "erro"; msg?: string };

/** Galeria do evento: envio em lote, capa, ordem, visibilidade e remoção. */
export function Gallery({ event, onCoverChange }: { event: EventRow; onCoverChange: (id: string | null) => void }) {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const uploading = jobs.some((j) => j.state === "fila" || j.state === "enviando");

  const load = useCallback(async () => {
    const { data, error } = await supabase!
      .from("event_media")
      .select("sort, media:media_assets(id, storage_path, width, height, alt, is_public, in_portfolio, variants)")
      .eq("event_id", event.id)
      .order("sort");
    if (error) return setError(friendly(error.message));
    setItems(((data ?? []) as unknown as GalleryItem[]).filter((i) => i.media));
  }, [event.id]);
  useEffect(() => { void load(); }, [load]);

  async function upload(files: File[]) {
    if (!files.length) return;
    setError(null);
    const start = jobs.length;
    setJobs((j) => [...j, ...files.map((f) => ({ name: f.name, state: "fila" as const }))]);
    const patch = (i: number, p: Partial<Job>) => setJobs((j) => j.map((x, k) => (k === start + i ? { ...x, ...p } : x)));
    let sort = Math.max(0, ...(items ?? []).map((i) => i.sort));
    let cover = event.cover_media_id;
    const date = event.starts_at.slice(0, 10);
    // um arquivo por vez: mantém a memória do navegador sob controle com fotos grandes
    for (const [i, file] of files.entries()) {
      patch(i, { state: "enviando" });
      try {
        const { id: mediaId } = await uploadPhoto(file, `eventos/${event.id}`, {
          alt: `Foto do jogo ${event.title}`, sport: event.sport, event_label: event.title, event_date: date, is_public: authorized,
        });
        const link = await supabase!.from("event_media").insert({ event_id: event.id, media_id: mediaId, sort: ++sort });
        if (link.error) throw new Error(link.error.message);
        if (!cover && authorized) {
          const c = await supabase!.from("public_events").update({ cover_media_id: mediaId }).eq("id", event.id);
          if (!c.error) { cover = mediaId; onCoverChange(mediaId); }
        }
        patch(i, { state: "ok" });
      } catch (e) {
        patch(i, { state: "erro", msg: friendly(e instanceof Error ? e.message : String(e)) });
      }
    }
    await load();
  }

  async function setCover(id: string | null) {
    const { error } = await supabase!.from("public_events").update({ cover_media_id: id }).eq("id", event.id);
    if (error) return setError(friendly(error.message));
    onCoverChange(id);
  }

  async function toggle(it: GalleryItem) {
    const { error } = await supabase!.from("media_assets").update({ is_public: !it.media.is_public }).eq("id", it.media.id);
    if (error) return setError(friendly(error.message));
    if (it.media.is_public && event.cover_media_id === it.media.id) await setCover(null);
    await load();
  }

  async function togglePortfolio(it: GalleryItem) {
    const { error } = await supabase!.from("media_assets").update({ in_portfolio: !it.media.in_portfolio }).eq("id", it.media.id);
    if (error) return setError(friendly(error.message));
    await load();
  }

  async function move(index: number, dir: -1 | 1) {
    if (!items) return;
    const a = items[index], b = items[index + dir];
    if (!b) return;
    // troca as posições; se estiverem iguais, renumera a partir da ordem atual
    const sa = a.sort === b.sort ? index + dir + 1 : b.sort;
    const sb = a.sort === b.sort ? index + 1 : a.sort;
    const r = await Promise.all([
      supabase!.from("event_media").update({ sort: sa }).eq("event_id", event.id).eq("media_id", a.media.id),
      supabase!.from("event_media").update({ sort: sb }).eq("event_id", event.id).eq("media_id", b.media.id),
    ]);
    const err = r.find((x) => x.error)?.error;
    if (err) setError(friendly(err.message));
    await load();
  }

  async function remove(it: GalleryItem) {
    if (event.cover_media_id === it.media.id) await setCover(null);
    // fotos enviadas por esta tela (pasta do evento) são apagadas de vez; as demais só saem da galeria
    const own = it.media.storage_path.startsWith(`eventos/${event.id}/`);
    const r = own
      ? await supabase!.from("media_assets").delete().eq("id", it.media.id)
      : await supabase!.from("event_media").delete().eq("event_id", event.id).eq("media_id", it.media.id);
    if (r.error) return setError(friendly(r.error.message));
    if (own) await supabase!.storage.from(BUCKET).remove(allPaths(it.media.storage_path, it.media.variants));
    await load();
  }

  const hidden = (items ?? []).filter((i) => !i.media.is_public).length;
  return (
    <section className="gallery" aria-labelledby="gal-title">
      <div className="page-head">
        <h2 id="gal-title">Fotos do evento</h2>
        {items && <span className="muted">{items.length} foto{items.length === 1 ? "" : "s"}{hidden ? `, ${hidden} oculta${hidden === 1 ? "" : "s"}` : ""}</span>}
      </div>

      <div
        className={`drop ${drag ? "is-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void upload([...e.dataTransfer.files]); }}
      >
        <label className="check">
          <input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} />
          <span>
            Confirmo que as pessoas nas fotos autorizaram o uso de imagem (os responsáveis, no caso de menores).
            <small className="muted"> Sem esta confirmação, as fotos são enviadas ocultas e não aparecem no site.</small>
          </span>
        </label>
        <p>Arraste as fotos para cá ou</p>
        <button type="button" className="btn" disabled={uploading} onClick={() => input.current?.click()}>Escolher fotos</button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { void upload([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <small className="muted">JPG, PNG ou WebP. Cada foto é reduzida para no máximo 2400 px antes do envio; o original fica com você.</small>
      </div>

      {jobs.length > 0 && (
        <ul className="jobs" aria-live="polite">
          {jobs.map((j, i) => (
            <li key={i} className={`job is-${j.state}`}>
              <span>{j.name}</span>
              <span>{j.state === "fila" ? "Na fila" : j.state === "enviando" ? "Enviando…" : j.state === "ok" ? "Enviada" : j.msg}</span>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {items && items.length === 0 && <p className="muted">Nenhuma foto ainda.</p>}
      {items && items.length > 0 && (
        <ul className="thumbs">
          {items.map((it, i) => {
            const isCover = event.cover_media_id === it.media.id;
            return (
              <li key={it.media.id} className={`thumb ${it.media.is_public ? "" : "is-hidden"}`}>
                <img src={publicUrl(it.media.storage_path)} alt={it.media.alt} loading="lazy" />
                <span className="thumb-tags">
                  {isCover && <span className="tag tag-gold">Capa</span>}
                  {!it.media.is_public && <span className="tag">Oculta</span>}
                </span>
                <span className="thumb-actions">
                  <button type="button" className="icon" aria-label="Mover para trás" disabled={i === 0} onClick={() => void move(i, -1)}>‹</button>
                  <button type="button" className="icon" aria-label="Mover para frente" disabled={i === items.length - 1} onClick={() => void move(i, 1)}>›</button>
                  {it.media.is_public && !isCover && <button type="button" className="mini" onClick={() => void setCover(it.media.id)}>Usar como capa</button>}
                  <button
                    type="button"
                    className="mini"
                    title={it.media.is_public ? "Esconder do site" : "Mostrar no site: confirme antes que há autorização de imagem"}
                    onClick={() => void toggle(it)}
                  >
                    {it.media.is_public ? "Ocultar" : "Mostrar (autorizada)"}
                  </button>
                  {it.media.is_public && (
                    <button type="button" className="mini" aria-pressed={!!it.media.in_portfolio} onClick={() => void togglePortfolio(it)}
                      title="Mostrar também no portfólio da página inicial">
                      {it.media.in_portfolio ? "No portfólio ✓" : "Pôr no portfólio"}
                    </button>
                  )}
                  <ConfirmButton label="Remover" confirm="Confirmar" onConfirm={() => remove(it)} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
