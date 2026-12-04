import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { friendly, SITE_URL, SUPABASE_URL, supabase } from "../lib/sb";
import { createDraft, MEDIA_COLS, publish, removeMedia, statusOf, uploadLogo, viewUrls, type Media, type Section } from "../lib/media";
import { heroAdapter, MediaLibrary, portfolioAdapter } from "./MediaLibrary";
import { ConfirmButton } from "./EventForm";
import { useRole } from "./Panel";

/** Gerenciar Site: tudo o que aparece no site público, editado aqui e mostrado na próxima visita, sem novo deploy. */
export const SITE_SECTIONS: { path: string; label: string }[] = [
  { path: "visao-geral", label: "Visão geral" },
  { path: "home", label: "Home" },
  { path: "portfolio", label: "Portfólio" },
  { path: "galerias", label: "Galerias" },
  { path: "equipe", label: "Equipe" },
  { path: "servicos", label: "Serviços e preços" },
  { path: "identidade", label: "Identidade visual" },
  { path: "textos", label: "Textos institucionais" },
  { path: "contato", label: "Contato" },
  { path: "redes", label: "Redes sociais" },
  { path: "comercial", label: "Configurações comerciais" },
  { path: "deslocamento", label: "Configurações de deslocamento" },
];

const Msg = ({ m }: { m: { ok: boolean; t: string } | null }) => (m ? <p className={m.ok ? "ok" : "error"} role={m.ok ? "status" : "alert"}>{m.t}</p> : null);
const OwnerNote = ({ what }: { what: string }) => <p className="notice">Só o responsável altera {what}. Você pode ver, mas não salvar.</p>;

// ------------------------------------------------------------------ visão geral
export function SiteOverview() {
  const [rows, setRows] = useState<Pick<Media, "section" | "is_public" | "storage_bucket" | "published_at" | "storage_path" | "in_portfolio">[] | null>(null);
  const [log, setLog] = useState<{ id: number; table_name: string; action: string; at: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const a = await supabase!.from("media_assets").select("section, is_public, storage_bucket, published_at, storage_path, in_portfolio");
      if (a.error) return setError(friendly(a.error.message));
      setRows(a.data as never);
      const b = await supabase!.from("audit_log").select("id, table_name, action, at")
        .in("table_name", ["media_assets", "team_members", "settings", "public_events", "catalog_items", "availability_blocks"]).order("at", { ascending: false }).limit(8);
      setLog((b.data ?? []) as never);
    })();
  }, []);
  const count = (sec: string) => {
    const list = (rows ?? []).filter((r) => (sec === "portfolio" ? r.section === "portfolio" || r.in_portfolio : r.section === sec));
    const pub = list.filter((r) => statusOf(r as Media) === "publicado").length;
    return { pub, draft: list.length - pub };
  };
  const NAMES: Record<string, string> = { media_assets: "Foto", team_members: "Equipe", settings: "Configurações", public_events: "Evento", catalog_items: "Serviço ou preço", availability_blocks: "Agenda" };
  const ACT: Record<string, string> = { INSERT: "criado", UPDATE: "alterado", DELETE: "excluído" };
  const cards = [
    { path: "home", label: "Abertura (Home)", sec: "home" }, { path: "portfolio", label: "Portfólio", sec: "portfolio" },
    { path: "galerias", label: "Galerias", sec: "galeria" }, { path: "equipe", label: "Equipe", sec: "equipe" },
  ];
  return (
    <section>
      <div className="page-head">
        <h1>Gerenciar Site</h1>
        {SITE_URL && <a className="btn" href={SITE_URL} target="_blank" rel="noopener noreferrer">Visualizar site</a>}
      </div>
      <p className="muted">O que for publicado aqui aparece no site para quem abrir ou recarregar a página. Não é preciso publicar o site de novo.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="overview">
        {cards.map((c) => {
          const n = count(c.sec);
          return (
            <li key={c.path} className="card">
              <h2>{c.label}</h2>
              <p><strong className="big">{rows ? n.pub : "…"}</strong> publicada{n.pub === 1 ? "" : "s"}{n.draft ? <span className="muted"> · {n.draft} fora do site</span> : null}</p>
              <Link className="mini" to={`/site/${c.path}`}>Abrir</Link>
            </li>
          );
        })}
        {SITE_SECTIONS.slice(5).map((s) => (
          <li key={s.path} className="card"><h2>{s.label}</h2><Link className="mini" to={`/site/${s.path}`}>Abrir</Link></li>
        ))}
      </ul>
      {log.length > 0 && (
        <div className="card">
          <h2>Últimas alterações</h2>
          <ul className="log">
            {log.map((l) => <li key={l.id}><span>{NAMES[l.table_name] ?? l.table_name} {ACT[l.action] ?? l.action.toLowerCase()}</span><time dateTime={l.at}>{new Date(l.at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</time></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ Home
export function SiteHome() {
  return (
    <section>
      <div className="page-head"><h1>Home</h1>{SITE_URL && <a className="btn-quiet" href={SITE_URL} target="_blank" rel="noopener noreferrer">Visualizar site</a>}</div>
      <MediaLibrary adapter={heroAdapter} categories={false} title="Fotos da abertura"
        help="As fotos publicadas se alternam no topo da página inicial, nesta ordem. Prefira fotos verticais com pelo menos 1600 px de altura." />
      <Banners />
      <p className="muted">Títulos e textos da página inicial ficam em <Link to="/site/textos">Textos institucionais</Link>.</p>
    </section>
  );
}

/** Foto única de um lugar do site (troca = envia, publica e liga; a anterior enviada pelo Studio é apagada). */
async function uploadPublished(file: File, section: Section, folder: string, alt: string) {
  const { media, lowRes } = await createDraft(file, { section, folder, meta: { alt } });
  try {
    return { media: await publish(media), lowRes };
  } catch (e) {
    await removeMedia(media);
    throw e;
  }
}
async function dropOld(m: Media | null) {
  if (m && !m.storage_path.startsWith("/")) await removeMedia(m).catch(() => undefined);
}

function PhotoSlot({ label, media, onFile, onReset, disabled, hint }: { label: string; media: Media | null; onFile: (f: File) => Promise<void>; onReset?: () => Promise<void>; disabled?: boolean; hint?: string }) {
  const [url, setUrl] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (media) void viewUrls([media]).then((u) => setUrl(u[media.id])); else setUrl(undefined); }, [media]);
  return (
    <div className="slot">
      <p className="slot-label">{label}</p>
      <div className="slot-img">{url ? <img src={url} alt={media?.alt ?? ""} style={{ objectPosition: `${(media?.focal_x ?? 0.5) * 100}% ${(media?.focal_y ?? 0.5) * 100}%` }} /> : <span className="muted">Foto padrão do site</span>}</div>
      {hint && <small className="muted">{hint}</small>}
      {!disabled && (
        <>
          <label className="check"><input type="checkbox" checked={authorized} onChange={(e) => setAuthorized(e.target.checked)} /><span>As pessoas na foto autorizaram o uso de imagem.</span></label>
          <div className="actions">
            <button type="button" className="mini" disabled={busy || !authorized} onClick={() => file.current?.click()}>{busy ? "Enviando…" : "Trocar foto"}</button>
            {onReset && media && <ConfirmButton label="Voltar ao padrão" confirm="Confirmar" disabled={busy} onConfirm={async () => { setBusy(true); try { await onReset(); setMsg({ ok: true, t: "O site voltou à foto padrão." }); } catch (e) { setMsg({ ok: false, t: friendly((e as Error).message) }); } finally { setBusy(false); } }} />}
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label={`Foto nova: ${label}`} onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              setBusy(true); setMsg(null);
              try { await onFile(f); setMsg({ ok: true, t: "Foto trocada e publicada no site." }); } catch (er) { setMsg({ ok: false, t: friendly((er as Error).message) }); } finally { setBusy(false); }
            }} />
          </div>
        </>
      )}
      <Msg m={msg} />
    </div>
  );
}

function Banners() {
  const [map, setMap] = useState<Record<string, Media | null> | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase!.from("site_images").select(`key, media:media_assets(${MEDIA_COLS})`);
    setMap(Object.fromEntries(((data ?? []) as unknown as { key: string; media: Media | null }[]).map((r) => [r.key, r.media])));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const slots = [
    { key: "servicos_retrato", label: "Retrato da seção de serviços", alt: "Fotógrafo da GK Mídias em ação" },
    { key: "fechamento", label: "Fundo da chamada final", alt: "Kaique, fundador da GK Mídias" },
  ];
  return (
    <div className="card">
      <h2>Banners da página inicial</h2>
      <div className="slots">
        {slots.map((s) => (
          <PhotoSlot key={s.key} label={s.label} media={map?.[s.key] ?? null}
            onFile={async (f) => {
              const old = map?.[s.key] ?? null;
              const { media } = await uploadPublished(f, "banner", "banners", s.alt);
              const { error } = await supabase!.from("site_images").upsert({ key: s.key, media_id: media.id });
              if (error) { await removeMedia(media); throw new Error(error.message); }
              await dropOld(old);
              await load();
            }}
            onReset={async () => {
              const old = map?.[s.key] ?? null;
              const { error } = await supabase!.from("site_images").delete().eq("key", s.key);
              if (error) throw new Error(error.message);
              await dropOld(old);
              await load();
            }} />
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Portfólio e galerias
export function SitePortfolio() {
  return (
    <section>
      <div className="page-head"><h1>Portfólio</h1>{SITE_URL && <a className="btn-quiet" href={`${SITE_URL}/#portfolio`} target="_blank" rel="noopener noreferrer">Visualizar site</a>}</div>
      <MediaLibrary adapter={portfolioAdapter} title="Fotos do portfólio"
        help="A categoria vira o filtro do portfólio no site (Futsal, Futebol, Artes…). Fotos de destaque aparecem maiores. Fotos com menos de 1600 px aparecem em tamanho menor." />
    </section>
  );
}

export function SiteGalleries() {
  const [list, setList] = useState<{ id: string; title: string; slug: string; status: string; starts_at: string; event_media: { count: number }[] }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void supabase!.from("public_events").select("id, title, slug, status, starts_at, event_media(count)").order("starts_at", { ascending: false })
      .then(({ data, error }) => (error ? setError(friendly(error.message)) : setList((data ?? []) as never)));
  }, []);
  return (
    <section>
      <div className="page-head"><h1>Galerias</h1><Link className="btn" to="/eventos/novo">Criar galeria</Link></div>
      <p className="muted">Cada galeria é a página de um jogo ou evento no site. Crie o evento, envie as fotos (várias de uma vez), organize a ordem, escolha a capa e publique.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {list && list.length === 0 && <p className="muted">Nenhuma galeria ainda.</p>}
      {list && list.length > 0 && (
        <table className="table">
          <thead><tr><th>Galeria</th><th>Data</th><th>Fotos</th><th>Situação</th><th /></tr></thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.id}>
                <td>{e.title}</td>
                <td className="nowrap" data-label="Data">{new Date(e.starts_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td>
                <td data-label="Fotos">{e.event_media?.[0]?.count ?? 0}</td>
                <td data-label="Situação">{e.status === "published" ? "Publicada" : "Rascunho"}</td>
                <td className="nowrap"><Link className="mini" to={`/eventos/${e.id}`}>Abrir</Link>{e.status === "published" && SITE_URL && <> <a className="mini" href={`${SITE_URL}/eventos/${e.slug}`} target="_blank" rel="noopener noreferrer">Ver no site</a></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ Equipe
type Member = {
  id: string; name: string; role_label: string | null; bio: string | null; instagram: string | null; active: boolean; sort: number;
  photo_caption: string | null; photo2_caption: string | null; photo: Media | null; photo2: Media | null;
};
export function SiteTeam() {
  const owner = useRole() === "owner";
  const [list, setList] = useState<Member[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("team_members")
      .select(`id, name, role_label, bio, instagram, active, sort, photo_caption, photo2_caption, photo:media_assets!team_members_photo_media_id_fkey(${MEDIA_COLS}), photo2:media_assets!team_members_photo2_media_id_fkey(${MEDIA_COLS})`)
      .order("sort");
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
    <section>
      <div className="page-head">
        <h1>Equipe</h1>
        {owner && <button type="button" className="btn-quiet" onClick={() => void add()}>Adicionar integrante</button>}
      </div>
      <p className="muted">Seção "Quem faz a GK": duas fotos por pessoa, com legenda. A frase com assinatura dourada fica em <Link to="/site/textos">Textos institucionais</Link>.</p>
      {!owner && <OwnerNote what="a equipe" />}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="team-admin">{(list ?? []).map((m) => <MemberForm key={m.id} m={m} owner={owner} onChange={load} />)}</ul>
    </section>
  );
}

function MemberForm({ m, owner, onChange }: { m: Member; owner: boolean; onChange: () => Promise<void> }) {
  const [v, setV] = useState({ name: m.name, role_label: m.role_label ?? "", bio: m.bio ?? "", instagram: m.instagram ?? "", active: m.active, sort: m.sort, photo_caption: m.photo_caption ?? "", photo2_caption: m.photo2_caption ?? "" });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (v.name.trim().length < 2) return setMsg({ ok: false, t: "Informe o nome." });
    if (v.instagram && !/^@?[A-Za-z0-9._]{1,30}$/.test(v.instagram.trim())) return setMsg({ ok: false, t: "Instagram inválido." });
    setBusy(true);
    const { error } = await supabase!.from("team_members").update({
      name: v.name.trim(), role_label: v.role_label.trim() || null, bio: v.bio.trim() || null, instagram: v.instagram.trim().replace(/^@/, "") || null,
      active: v.active, sort: v.sort, photo_caption: v.photo_caption.trim() || null, photo2_caption: v.photo2_caption.trim() || null,
    }).eq("id", m.id);
    setBusy(false);
    setMsg(error ? { ok: false, t: friendly(error.message) } : { ok: true, t: "Salvo. Já aparece no site." });
    if (!error) await onChange();
  }
  const swap = (field: "photo_media_id" | "photo2_media_id", old: Media | null) => async (f: File) => {
    const { media } = await uploadPublished(f, "equipe", "equipe", `${v.name} — equipe GK Mídias`);
    const { error } = await supabase!.from("team_members").update({ [field]: media.id }).eq("id", m.id);
    if (error) { await removeMedia(media); throw new Error(error.message); }
    if (old?.section === "equipe") await dropOld(old);
    await onChange();
  };
  return (
    <li className="card team-admin-item">
      <div className="slots">
        <PhotoSlot label="Foto 1" media={m.photo} disabled={!owner} onFile={swap("photo_media_id", m.photo)} />
        <PhotoSlot label="Foto 2" media={m.photo2} disabled={!owner} onFile={swap("photo2_media_id", m.photo2)} />
      </div>
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset disabled={!owner || busy}>
          <label>Nome<input value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
          <label>Função (só a confirmada)<input value={v.role_label} maxLength={80} onChange={(e) => setV({ ...v, role_label: e.target.value })} placeholder="Equipe GK Mídias" /></label>
          <label>Legenda da foto 1<input value={v.photo_caption} maxLength={80} onChange={(e) => setV({ ...v, photo_caption: e.target.value })} placeholder="Vazio: mostra a função" /></label>
          <label>Legenda da foto 2<input value={v.photo2_caption} maxLength={80} onChange={(e) => setV({ ...v, photo2_caption: e.target.value })} placeholder="Ex.: Em ação" /></label>
          <label className="span2">Texto<textarea rows={3} maxLength={600} value={v.bio} onChange={(e) => setV({ ...v, bio: e.target.value })} /></label>
          <label>Instagram (opcional)<input value={v.instagram} onChange={(e) => setV({ ...v, instagram: e.target.value })} placeholder="@usuario" /></label>
          <label>Ordem<input type="number" min={0} max={99} value={v.sort} onChange={(e) => setV({ ...v, sort: Number(e.target.value) || 0 })} /></label>
          <label className="check span2"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /><span>Mostrar no site</span></label>
          <Msg m={msg} />
          {owner && (
            <div className="actions span2">
              <button type="submit" className="btn">Salvar</button>
              <ConfirmButton label="Remover integrante" confirm="Confirmar remoção" onConfirm={async () => {
                const { error } = await supabase!.from("team_members").delete().eq("id", m.id);
                if (error) return setMsg({ ok: false, t: friendly(error.message) });
                await onChange();
              }} />
            </div>
          )}
        </fieldset>
      </form>
    </li>
  );
}

// ------------------------------------------------------------------ Serviços e preços
type Item = {
  id: string; kind: string; name: string; slug: string; description: string | null; category: string | null; unit_cents: number; duration_minutes: number | null;
  active: boolean; is_public: boolean; sort: number; image: Media | null;
};
const reais = (c: number) => (c / 100).toFixed(2).replace(".", ",");
const cents = (s: string) => { const n = Number(s.replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN; };
const slugify = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const KIND: Record<string, string> = { package: "Cobertura (agendamento)", addon: "Adicional", service: "Serviço", product: "Produto" };

export function SiteServices() {
  const owner = useRole() === "owner";
  const [list, setList] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from("catalog_items")
      .select(`id, kind, name, slug, description, category, unit_cents, duration_minutes, active, is_public, sort, image:media_assets(${MEDIA_COLS})`).order("sort");
    if (error) return setError(friendly(error.message));
    setList((data ?? []) as unknown as Item[]);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function add() {
    const name = "Novo serviço";
    const { error } = await supabase!.from("catalog_items").insert({ kind: "service", name, slug: `${slugify(name)}-${Date.now().toString(36)}`, model: "fixed", unit_cents: 0, active: false, sort: (list?.length ?? 0) + 1 });
    if (error) return setError(friendly(error.message));
    await load();
  }
  return (
    <section>
      <div className="page-head"><h1>Serviços e preços</h1>{owner && <button type="button" className="btn-quiet" onClick={() => void add()}>Adicionar serviço</button>}</div>
      <p className="muted">Preço novo vale para os orçamentos feitos a partir de agora. Pedidos já feitos guardam o valor da época. Preço zero = "sob orçamento" (aparece no site e o cliente pede o valor pelo WhatsApp).</p>
      {!owner && <OwnerNote what="serviços e preços" />}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="svc-admin">{(list ?? []).map((it) => <ServiceForm key={it.id} it={it} owner={owner} onChange={load} />)}</ul>
    </section>
  );
}

function ServiceForm({ it, owner, onChange }: { it: Item; owner: boolean; onChange: () => Promise<void> }) {
  const [v, setV] = useState({ name: it.name, description: it.description ?? "", category: it.category ?? "", price: reais(it.unit_cents), duration: it.duration_minutes == null ? "" : String(it.duration_minutes), active: it.active, is_public: it.is_public, sort: it.sort });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  async function save() {
    const c = cents(v.price);
    if (Number.isNaN(c)) return setMsg({ ok: false, t: "Preço inválido. Use, por exemplo, 60,00." });
    if (v.name.trim().length < 3) return setMsg({ ok: false, t: "Informe o nome do serviço." });
    if (v.duration && !/^\d{1,3}$/.test(v.duration)) return setMsg({ ok: false, t: "Duração em minutos (só números)." });
    const { error, count } = await supabase!.from("catalog_items").update({
      name: v.name.trim(), description: v.description.trim() || null, category: v.category.trim() || null, unit_cents: c,
      duration_minutes: v.duration ? Number(v.duration) : null, active: v.active, is_public: v.is_public, sort: v.sort,
    }, { count: "exact" }).eq("id", it.id);
    if (error) return setMsg({ ok: false, t: friendly(error.message) });
    if (count === 0) return setMsg({ ok: false, t: "Sem permissão: só o responsável altera preços." });
    setMsg({ ok: true, t: c === it.unit_cents ? "Salvo." : `Salvo. Novos orçamentos já usam R$ ${reais(c)}.` });
    await onChange();
  }
  return (
    <li className="card svc-item">
      {it.kind !== "addon" && (
        <PhotoSlot label="Foto do serviço" media={it.image} disabled={!owner} hint="Aparece ao lado do serviço na página inicial."
          onFile={async (f) => {
            const { media } = await uploadPublished(f, "servico", "servicos", `Exemplo do serviço ${it.name}`);
            const { error } = await supabase!.from("catalog_items").update({ image_media_id: media.id }).eq("id", it.id);
            if (error) { await removeMedia(media); throw new Error(error.message); }
            await dropOld(it.image);
            await onChange();
          }}
          onReset={async () => {
            const { error } = await supabase!.from("catalog_items").update({ image_media_id: null }).eq("id", it.id);
            if (error) throw new Error(error.message);
            await dropOld(it.image);
            await onChange();
          }} />
      )}
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <fieldset disabled={!owner}>
          <legend>{KIND[it.kind] ?? it.kind}</legend>
          <label>Nome<input value={v.name} maxLength={80} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
          <label>Preço (R$)<input inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} /></label>
          <label className="span2">Descrição<textarea rows={2} maxLength={300} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
          <label>Categoria<input value={v.category} maxLength={40} onChange={(e) => setV({ ...v, category: e.target.value })} placeholder="Vídeos, Artes, Fotografia…" /></label>
          {it.kind === "package" && <label>Duração de cada partida (min)<input inputMode="numeric" value={v.duration} onChange={(e) => setV({ ...v, duration: e.target.value })} /></label>}
          <label>Ordem<input type="number" min={0} max={99} value={v.sort} onChange={(e) => setV({ ...v, sort: Number(e.target.value) || 0 })} /></label>
          <label className="check"><input type="checkbox" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /><span>Disponível para contratar</span></label>
          <label className="check"><input type="checkbox" checked={v.is_public} onChange={(e) => setV({ ...v, is_public: e.target.checked })} /><span>Mostrar no site</span></label>
          <Msg m={msg} />
          {owner && <div className="actions span2"><button type="submit" className="btn">Salvar</button></div>}
        </fieldset>
      </form>
    </li>
  );
}

// ------------------------------------------------------------------ Identidade visual
export function SiteBrand() {
  const owner = useRole() === "owner";
  const [path, setPath] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { void supabase!.from("settings").select("logo_path").maybeSingle().then(({ data }) => setPath((data as { logo_path: string | null } | null)?.logo_path ?? null)); }, []);
  const src = path ? `${SUPABASE_URL}/storage/v1/object/public/media/${path}` : "/marca/logo-gk-midias-288.png";
  async function setLogo(p: string | null) {
    const old = path;
    const { error, count } = await supabase!.from("settings").update({ logo_path: p }, { count: "exact" }).eq("id", true);
    if (error || count === 0) throw new Error(error ? error.message : "Sem permissão: só o responsável troca a logo.");
    setPath(p);
    if (old) await supabase!.storage.from("media").remove([old]);
  }
  return (
    <section>
      <div className="page-head"><h1>Identidade visual</h1>{SITE_URL && <a className="btn-quiet" href={SITE_URL} target="_blank" rel="noopener noreferrer">Visualizar site</a>}</div>
      {!owner && <OwnerNote what="a logo" />}
      <div className="card">
        <h2>Logo</h2>
        <p className="muted">A logo aparece no cabeçalho, no menu do celular e no rodapé, sempre sobre uma placa clara (as letras são azul-marinho). Envie PNG com fundo transparente ou WebP. O ícone da aba e do celular continua o do mascote.</p>
        <div className="logo-preview">
          <span className="on-dark"><span className="plate"><img src={src} alt="Logo atual" /></span></span>
          <span className="on-light"><img src={src} alt="" /></span>
        </div>
        <p className="muted small">{path ? "Logo enviada pelo Studio." : "Logo oficial que está no site (02/12/2026)."}</p>
        {owner && (
          <div className="actions">
            <button type="button" className="btn" disabled={busy != null} onClick={() => file.current?.click()}>{busy != null ? `Enviando ${busy}%` : "Enviar nova logo"}</button>
            {path && <ConfirmButton label="Voltar para a logo oficial" confirm="Confirmar" onConfirm={async () => { try { await setLogo(null); setMsg({ ok: true, t: "Logo oficial de volta no site." }); } catch (e) { setMsg({ ok: false, t: friendly((e as Error).message) }); } }} />}
            <input ref={file} type="file" accept="image/png,image/webp" hidden aria-label="Arquivo da logo" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = "";
              if (!f) return;
              setBusy(0); setMsg(null);
              let up: string | null = null;
              try { up = await uploadLogo(f, setBusy); await setLogo(up); setMsg({ ok: true, t: "Logo trocada. Já aparece no site." }); }
              catch (er) { if (up) await supabase!.storage.from("media").remove([up]); setMsg({ ok: false, t: friendly((er as Error).message) }); }
              finally { setBusy(null); }
            }} />
          </div>
        )}
        <Msg m={msg} />
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Textos
/** Textos padrão (os mesmos de apps/site/src/content.ts). Campo vazio = vale o padrão. */
const TEXTS: { key: string; label: string; def: string; long?: boolean; group: string }[] = [
  { group: "Abertura", key: "hero_title", label: "Título", def: "Mais que fotografias. Histórias que o esporte escreve." },
  { group: "Abertura", key: "hero_subtitle", label: "Texto", def: "Transformamos a intensidade de cada partida em registros que eternizam a emoção, a dedicação e a essência de cada atleta.", long: true },
  { group: "Portfólio", key: "portfolio_title", label: "Título", def: "O jogo visto de perto." },
  { group: "Serviços", key: "services_title", label: "Título", def: "O que a GK entrega" },
  { group: "Serviços", key: "services_intro", label: "Texto", def: "Cobertura, vídeo e design esportivo para atletas, famílias, clubes e campeonatos. O orçamento sai na hora, com o deslocamento incluído.", long: true },
  { group: "Como funciona", key: "how_title", label: "Título", def: "Como funciona a contratação" },
  { group: "Como funciona", key: "how_intro", label: "Texto", def: "Tudo pelo site, com o valor fechado antes do pagamento.", long: true },
  { group: "Quem faz a GK", key: "team_title", label: "Título", def: "Quem está por trás das lentes" },
  { group: "Quem faz a GK", key: "team_intro", label: "Frase (barra dourada)", def: "Cada partida carrega uma história. Nosso objetivo é transformar esses momentos em registros que transmitam emoção, dedicação e a essência de cada atleta.", long: true },
  { group: "Quem faz a GK", key: "team_quote_author", label: "Assinatura da frase (em dourado)", def: "Ana Clara" },
  { group: "Chamada final", key: "closing_title", label: "Título", def: "Sua próxima partida merece ser eternizada." },
  { group: "Chamada final", key: "closing_subtitle", label: "Texto", def: "Escolha o serviço, informe o local e receba o orçamento na hora.", long: true },
  { group: "Rodapé", key: "footer_tagline", label: "Frase do rodapé", def: "Fotografia e produção audiovisual esportiva." },
];

export function SiteTexts() {
  const owner = useRole() === "owner";
  const [v, setV] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void supabase!.from("site_texts").select("key, value").then(({ data }) => setV(Object.fromEntries((data ?? []).map((r: { key: string; value: string }) => [r.key, r.value]))));
  }, []);
  const groups = useMemo(() => [...new Set(TEXTS.map((t) => t.group))], []);
  async function save() {
    setMsg(null);
    const rows = TEXTS.filter((t) => (v[t.key] ?? "").trim()).map((t) => ({ key: t.key, value: v[t.key].trim() }));
    const empty = TEXTS.filter((t) => !(v[t.key] ?? "").trim()).map((t) => t.key);
    if (rows.some((r) => r.value.length > 400)) return setMsg({ ok: false, t: "Cada texto pode ter até 400 caracteres." });
    setBusy(true);
    const a = rows.length ? await supabase!.from("site_texts").upsert(rows) : { error: null };
    const b = empty.length ? await supabase!.from("site_texts").delete().in("key", empty) : { error: null };
    setBusy(false);
    const err = a.error ?? b.error;
    setMsg(err ? { ok: false, t: friendly(err.message) } : { ok: true, t: "Textos salvos. Já aparecem no site; campos vazios voltam ao texto padrão." });
  }
  return (
    <section>
      <div className="page-head"><h1>Textos institucionais</h1>{SITE_URL && <a className="btn-quiet" href={SITE_URL} target="_blank" rel="noopener noreferrer">Visualizar site</a>}</div>
      {!owner && <OwnerNote what="os textos" />}
      <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {groups.map((g) => (
          <fieldset key={g} disabled={!owner || busy}>
            <legend>{g}</legend>
            {TEXTS.filter((t) => t.group === g).map((t) => (
              <label key={t.key} className={t.long ? "span2" : ""}>
                {t.label}
                {t.long ? (
                  <textarea rows={2} maxLength={400} value={v[t.key] ?? ""} placeholder={t.def} onChange={(e) => setV({ ...v, [t.key]: e.target.value })} />
                ) : (
                  <input maxLength={400} value={v[t.key] ?? ""} placeholder={t.def} onChange={(e) => setV({ ...v, [t.key]: e.target.value })} />
                )}
                <small className="muted">{(v[t.key] ?? "").length}/400 · vazio usa o texto padrão</small>
              </label>
            ))}
          </fieldset>
        ))}
        <Msg m={msg} />
        {owner && <div className="actions"><button type="submit" className="btn" disabled={busy}>{busy ? "Salvando…" : "Salvar textos"}</button></div>}
      </form>
    </section>
  );
}
