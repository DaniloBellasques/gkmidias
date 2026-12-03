import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { friendly, supabase, type EventRow } from "../lib/sb";

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
export const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));

type Row = Pick<EventRow, "id" | "slug" | "title" | "starts_at" | "status" | "city" | "banlek_album_url"> & { gallery: { count: number }[] };

export function Events() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | "draft" | "published">("");

  useEffect(() => {
    void supabase!
      .from("public_events")
      .select("id, slug, title, starts_at, status, city, banlek_album_url, gallery:event_media(count)")
      .order("starts_at", { ascending: false })
      .then(({ data, error }) => {
        if (error) setError(friendly(error.message));
        else setRows((data ?? []) as unknown as Row[]);
      });
  }, []);

  const list = useMemo(
    () => (rows ?? []).filter((r) => (!status || r.status === status) && (!q || norm(`${r.title} ${r.city ?? ""}`).includes(norm(q)))),
    [rows, q, status],
  );

  return (
    <section>
      <div className="page-head">
        <h1>Eventos</h1>
        <Link to="/eventos/novo" className="btn">Novo evento</Link>
      </div>
      <div className="filters">
        <label className="grow">
          Buscar
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Título ou cidade" />
        </label>
        <label>
          Situação
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="">Todos</option>
            <option value="published">Publicados</option>
            <option value="draft">Rascunhos</option>
          </select>
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!rows && !error && <p className="muted">Carregando…</p>}
      {rows && rows.length === 0 && (
        <div className="empty">
          <p>Nenhum evento cadastrado ainda.</p>
          <p className="muted">Cadastre o primeiro jogo: ele aparece no site assim que for publicado.</p>
        </div>
      )}
      {rows && rows.length > 0 && list.length === 0 && <p className="muted">Nenhum evento com esses filtros.</p>}
      {list.length > 0 && (
        <table className="table">
          <thead>
            <tr><th>Data</th><th>Evento</th><th>Fotos</th><th>Banlek</th><th>Situação</th></tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{fmtDateTime(r.starts_at)}</td>
                <td><Link to={`/eventos/${r.id}`} className="row-link">{r.title}</Link>{r.city && <span className="muted"> · {r.city}</span>}</td>
                <td data-label="Fotos">{r.gallery?.[0]?.count ?? 0}</td>
                <td data-label="Banlek">{r.banlek_album_url ? "Sim" : "—"}</td>
                <td><Status s={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function Status({ s }: { s: "draft" | "published" }) {
  return <span className={`status ${s === "published" ? "is-pub" : ""}`}>{s === "published" ? "Publicado" : "Rascunho"}</span>;
}
