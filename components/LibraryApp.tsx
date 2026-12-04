"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { CATEGORIES, FORMATS, formatOf, nodeLink } from "@/lib/format";

const Sunflower = dynamic(() => import("./Sunflower"), { ssr: false });

type User = { id: string; email: string; name: string; image: string };
type FileRow = { key: string; kind: string; url: string; name: string; title: string; brand: string; campaign: string; category: string; status: string; step: string; error: string;
  page_count: number; frame_count: number; cover_url: string; added_at: string; updated_at: string; added_by_name: string };
type Filters = { cat: string; brand: string; format: string; kind: string };
const NO_FILTERS: Filters = { cat: "", brand: "", format: "", kind: "" };
const BUSY = new Set(["queued", "reading", "summarising"]);
const FORMAT_ICON: Record<string, string> = { "Mobile screen": "📱", "Desktop screen": "🖥", "Web page": "🌐", "9:16 Vertical": "🎬", "4:5 Portrait": "🖼", "1:1 Square": "◻️", "16:9 Landscape": "▭", "4:3 Deck": "📊", "A4 / Print": "📄" };

const api = async (url: string, init?: RequestInit) => {
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
};
const arr = (v: any): any[] => (Array.isArray(v) ? v : []);
function timeAgo(iso?: string) {
  if (!iso) return ""; const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + "m ago"; if (s < 86400) return Math.floor(s / 3600) + "h ago";
  if (s < 86400 * 30) return Math.floor(s / 86400) + "d ago"; return new Date(iso).toLocaleDateString();
}
function initials(s: string) { const w = String(s || "").replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean); return ((w[0] || "F")[0] + ((w[1] || "")[0] || "")).toUpperCase(); }
function tokens(q: string) { return q.toLowerCase().replace(/[“”"]/g, " ").split(/\s+/).filter(Boolean); }
function Hl({ text, terms }: { text?: string; terms: string[] }) {
  const t = String(text || "");
  const esc = terms.map(x => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean);
  if (!esc.length || !t) return <>{t}</>;
  const parts = t.split(new RegExp("(" + esc.join("|") + ")", "ig"));
  return <>{parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}</>;
}
function snippet(text: string, terms: string[], len = 140) {
  const t = String(text || ""); if (!t) return ""; const lo = t.toLowerCase(); let i = -1;
  for (const x of terms) { i = lo.indexOf(x); if (i >= 0) break; }
  if (i < 0) return t.slice(0, len) + (t.length > len ? "…" : "");
  const s = Math.max(0, i - 40); return (s > 0 ? "…" : "") + t.slice(s, s + len) + (s + len < t.length ? "…" : "");
}
function Bold({ text, q }: { text: string; q: string }) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<b>{text.slice(i, i + q.length)}</b>{text.slice(i + q.length)}</>;
}
function MdLinks({ text }: { text: string }) {
  const out: React.ReactNode[] = []; const re = /\[([^\]]{1,200})\]\((https:\/\/[^)\s]+)\)|\*\*([^*]{1,200})\*\*/g; let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(text))) { out.push(text.slice(last, m.index)); out.push(m[2] ? <a key={k++} href={m[2]} target="_blank" rel="noopener">{m[1]}</a> : <b key={k++}>{m[3]}</b>); last = m.index + m[0].length; }
  out.push(text.slice(last)); return <>{out}</>;
}

export default function LibraryApp({ user }: { user: User }) {
  const [files, setFiles] = useState<FileRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [route, setRoute] = useState<{ view: "home" } | { view: "file"; key: string; page?: string; frame?: string }>({ view: "home" });
  const [q, setQ] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [results, setResults] = useState<any>(null);
  const [searching, setSearching] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showAsk, setShowAsk] = useState(false);
  const [showTeam, setShowTeam] = useState(false);
  const [toast, setToast] = useState("");
  const [menu, setMenu] = useState(false);
  const toastT = useRef<any>(null);
  const say = useCallback((t: string) => { setToast(t); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(""), 2800); }, []);

  const loadFiles = useCallback(async () => { try { const j = await api("/api/files"); setFiles(j.files); } catch (e: any) { say(e.message); } setLoaded(true); }, [say]);
  useEffect(() => { loadFiles(); api("/api/me").then(setMe).catch(() => {}); }, [loadFiles]);
  useEffect(() => {
    const p = new URLSearchParams(location.search).get("figma");
    if (p) { say(p === "connected" ? "Figma connected" : "Couldn't connect Figma. Try again."); history.replaceState(null, "", location.pathname + location.hash); }
  }, [say]);
  // hash routing: #f-KEY
  useEffect(() => {
    const read = () => { const m = location.hash.match(/^#f-([0-9a-zA-Z]+)$/); setRoute(m ? { view: "file", key: m[1] } : { view: "home" }); };
    read(); window.addEventListener("hashchange", read); return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = (key?: string, page?: string, frame?: string) => {
    if (key) { history.pushState(null, "", "#f-" + key); setRoute({ view: "file", key, page, frame }); }
    else { history.pushState(null, "", location.pathname); setRoute({ view: "home" }); }
    window.scrollTo(0, 0);
  };
  // poll while indexing, and nudge the worker in case a step stalled
  const busy = files.some(f => BUSY.has(f.status));
  useEffect(() => {
    if (!busy) return;
    const a = setInterval(loadFiles, 6000);
    const b = setInterval(() => { fetch("/api/index/tick", { method: "POST" }).catch(() => {}); }, 45000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [busy, loadFiles]);
  // live search
  useEffect(() => {
    if (!q.trim() && !filters.format && !filters.kind) { setResults(null); return; }
    setSearching(true);
    const t = setTimeout(async () => {
      const p = new URLSearchParams({ q, ...filters });
      try { setResults(await api("/api/search?" + p)); } catch (e: any) { say(e.message); }
      setSearching(false);
    }, 180);
    return () => clearTimeout(t);
  }, [q, filters, say]);

  const ready = files.filter(f => f.status === "ready");
  const totals = { files: files.length, pages: files.reduce((a, f) => a + (f.page_count || 0), 0), frames: files.reduce((a, f) => a + (f.frame_count || 0), 0) };
  const figmaConnected = !!me?.figma?.connected;
  const inFile = route.view === "file";

  return (
    <div className={inFile ? "" : "home-view"}>
      <header className="top">
        <div className="wrap">
          <a className="brand" onClick={() => { setQ(""); setFilters(NO_FILTERS); go(); }}><i>🌻</i><b>tist</b><span>Figma Library</span></a>
          {inFile ? <TopSearch q={q} setQ={(v) => { setQ(v); if (v.trim()) go(); }} /> : null}
          <div className="actions">
            <button className="btn" onClick={() => setShowAsk(true)} title="Ask the library">✦<span className="lbl">Ask</span></button>
            <button className="btn primary" onClick={() => setShowAdd(true)}>＋<span className="lbl">Add Figma file</span></button>
            <div className="menu">
              <button className="btn" style={{ padding: "0 8px" }} onClick={() => setMenu(m => !m)} aria-label="Account">
                {user.image ? <img src={user.image} alt="" style={{ width: 26, height: 26, borderRadius: "50%" }} /> : initials(user.name || user.email)}
              </button>
              {menu ? (
                <div className="menu-pop" onMouseLeave={() => setMenu(false)}>
                  <div className="row"><b>{user.name || user.email}</b><br />{user.email}</div>
                  <div className="row">Figma: {figmaConnected ? `connected${me.figma.handle ? " as " + me.figma.handle : ""}` : "not connected"}</div>
                  {figmaConnected
                    ? <button onClick={async () => { await api("/api/auth/figma/disconnect", { method: "POST" }); setMe({ ...me, figma: { connected: false } }); setMenu(false); say("Figma disconnected"); }}>Disconnect Figma</button>
                    : <button onClick={() => (location.href = "/api/auth/figma/start")}>Connect Figma</button>}
                  <button onClick={() => { setShowTeam(true); setMenu(false); }}>Team</button>
                  <button onClick={() => (location.href = "/api/auth/signout")}>Sign out</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {!inFile ? (
        <section className="wrap">
          <div className="hero">
            <div>
              <div className="eyebrow">
                <span><b>{totals.files}</b>{totals.files === 1 ? " file" : " files"}</span><i>·</i>
                <span><b>{totals.pages}</b>{totals.pages === 1 ? " page" : " pages"}</span><i>·</i>
                <span><b>{totals.frames}</b>{totals.frames === 1 ? " frame" : " frames"}</span>
              </div>
              <h1 className="serif">Every Figma file, <em className="mapped" data-text="mapped.">mapped.</em></h1>
              <p>All of TIST&apos;s design files in one place. Each one is read frame by frame and summarised, so anyone can find what they need.</p>
              <BigSearch q={q} setQ={setQ}
                onScope={(qq, format, kind) => { setQ(qq); setFilters(f => ({ ...f, format, kind })); }}
                onOpenFile={(k) => go(k)} onOpenFrame={(k, p, fr) => go(k, p, fr)} />
            </div>
            <Sunflower />
          </div>
        </section>
      ) : null}

      <main className="wrap">
        {!figmaConnected && me ? (
          <div className="connect">
            <div style={{ fontSize: 22 }}>🔗</div>
            <div className="grow"><b>Connect your Figma account</b><span>Needed to add or re-index files. The library reads files with your own Figma access (view access is enough).</span></div>
            <a className="btn primary" href="/api/auth/figma/start">Connect Figma</a>
          </div>
        ) : null}
        {!loaded ? <div className="empty"><div className="spin" style={{ margin: "0 auto 12px", width: 22, height: 22 }} />Opening the library…</div>
          : inFile ? <FileView fileKey={route.key} focus={route} onBack={() => go()} onTag={(t) => { setQ(t); go(); }} say={say} reload={loadFiles} figmaConnected={figmaConnected} />
          : results || searching ? <Results q={q} results={results} searching={searching} filters={filters} setFilters={setFilters} files={files} openFile={go} />
          : <Home files={files} filters={filters} setFilters={setFilters} openFile={(k) => go(k)} onAdd={() => setShowAdd(true)} />}
      </main>
      <div className="wrap foot">Built for the TIST team · Every file is read frame by frame and summarised so anyone can find their way around.</div>

      {showAdd ? <AddModal onClose={() => setShowAdd(false)} files={files} figmaConnected={figmaConnected} onAdded={loadFiles} openFile={(k) => { setShowAdd(false); go(k); }} /> : null}
      {showAsk ? <AskModal onClose={() => setShowAsk(false)} /> : null}
      {showTeam ? <TeamModal onClose={() => setShowTeam(false)} /> : null}
      <div className={"toast" + (toast ? " show" : "")}>{toast}</div>
    </div>
  );
}

function TopSearch({ q, setQ }: { q: string; setQ: (v: string) => void }) {
  return (
    <div className={"search" + (q ? " has" : "")} id="searchBox">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
      <input type="search" placeholder="Search files, pages, frames, text…" value={q} onChange={e => setQ(e.target.value)} />
      <button className="clear" onClick={() => setQ("")} aria-label="Clear search">✕</button>
    </div>
  );
}

function BigSearch({ q, setQ, onScope, onOpenFile, onOpenFrame }: { q: string; setQ: (v: string) => void; onScope: (q: string, format: string, kind: string) => void; onOpenFile: (k: string) => void; onOpenFrame: (k: string, p: string, f: string) => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<any>(null);
  const [act, setAct] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { const t = document.activeElement?.tagName; if (e.key === "/" && t !== "INPUT" && t !== "TEXTAREA") { e.preventDefault(); input.current?.focus(); } };
    document.addEventListener("keydown", onKey); return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => { fetch("/api/suggest?q=" + encodeURIComponent(q)).then(r => r.json()).then(setData).catch(() => {}); }, 120);
    return () => clearTimeout(t);
  }, [q, open]);
  const query = q.trim();
  const items: { key: string; run: () => void; node: React.ReactNode; chip?: boolean; group: string }[] = [];
  if (data && !query) {
    arr(data.types).forEach((t: any) => items.push({ key: "t" + t.format, chip: true, group: "Browse by type", run: () => { onScope("", t.format, ""); setOpen(false); }, node: <>{FORMAT_ICON[t.format] || ""} {t.label}<span className="sg-n" style={{ marginLeft: 6 }}>{t.n}</span></> }));
    arr(data.popular).forEach((w: string) => items.push({ key: "p" + w, chip: true, group: "Popular in your library", run: () => setQ(w), node: <>{w}</> }));
  } else if (data && query) {
    arr(data.scopes).forEach((s: any) => items.push({ key: "s" + s.format, group: "Search in", run: () => { onScope(query, s.format, ""); setOpen(false); }, node: <><span className="sg-ic">{FORMAT_ICON[s.format] || "▢"}</span><span className="sg-t"><b>{query}</b><i> in </i>{s.label}</span><span className="sg-n">{s.n} {s.n === 1 ? "frame" : "frames"}</span></> }));
    if (data.components) items.push({ key: "comp", group: "Search in", run: () => { onScope(query, "", "component"); setOpen(false); }, node: <><span className="sg-ic">🔘</span><span className="sg-t"><b>{query}</b><i> in </i>components &amp; buttons</span><span className="sg-n">{data.components} frames</span></> });
    arr(data.words).forEach((w: string) => items.push({ key: "w" + w, group: "Suggestions", run: () => setQ(w), node: <><span className="sg-ic">↗</span><span className="sg-t"><Bold text={w} q={w.toLowerCase().includes(query.toLowerCase()) ? query : tokens(query).pop() || ""} /></span></> }));
    arr(data.jump?.files).forEach((f: any) => items.push({ key: "jf" + f.key, group: "Jump to", run: () => { setOpen(false); onOpenFile(f.key); }, node: <><span className="sg-ic">📁</span><span className="sg-t">{f.title}<i>  ·  file</i></span></> }));
    arr(data.jump?.frames).forEach((f: any) => items.push({ key: "jr" + f.frameId, group: "Jump to", run: () => { setOpen(false); onOpenFrame(f.fileKey, f.pageId, f.frameId); }, node: <><span className="sg-ic">{FORMAT_ICON[f.format] || "▢"}</span><span className="sg-t">{f.name}<i>  ·  {f.pageName}</i></span></> }));
  }
  const groups: string[] = []; items.forEach(i => { if (!groups.includes(i.group)) groups.push(i.group); });
  const showBox = open && (items.length > 0 || !!query);
  return (
    <div className={"bigsearch" + (q ? " has" : "") + (showBox ? " open" : "")}>
      <div className="bs-field">
        <svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
        <input ref={input} type="search" placeholder="Search files, pages, frames, text…" value={q} autoComplete="off" role="combobox" aria-expanded={showBox} aria-controls="suggest"
          onChange={e => { setQ(e.target.value); setAct(-1); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={e => {
            if (e.key === "ArrowDown" && items.length) { e.preventDefault(); setAct(a => (a + 1) % items.length); }
            else if (e.key === "ArrowUp" && items.length) { e.preventDefault(); setAct(a => (a - 1 + items.length) % items.length); }
            else if (e.key === "Enter") { e.preventDefault(); if (act >= 0 && items[act]) items[act].run(); else setOpen(false); }
            else if (e.key === "Escape") setOpen(false);
          }} />
        <kbd>/</kbd>
        <button className="clear" onClick={() => { setQ(""); input.current?.focus(); }} aria-label="Clear search">✕</button>
      </div>
      <div className="suggest" id="suggest" role="listbox">
        {!items.length && query ? <div className="sg-empty">{data ? "No matches yet. Keep typing, or press Enter to search everything." : "Searching…"}</div> : null}
        {groups.map(g => {
          const its = items.filter(i => i.group === g);
          return (
            <div key={g}>
              <div className="sg-h">{g}</div>
              {its[0]?.chip ? (
                <div className="sg-chips">{its.map(i => { const idx = items.indexOf(i); return <button key={i.key} type="button" className={"sg-chip" + (idx === act ? " act" : "")} onMouseDown={e => e.preventDefault()} onClick={i.run} onMouseEnter={() => setAct(idx)}>{i.node}</button>; })}</div>
              ) : its.map(i => { const idx = items.indexOf(i); return <div key={i.key} className={"sg" + (idx === act ? " act" : "")} role="option" aria-selected={idx === act} onMouseDown={e => e.preventDefault()} onClick={i.run} onMouseEnter={() => setAct(idx)}>{i.node}</div>; })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function StatusPill({ f }: { f: FileRow }) {
  if (f.status === "ready") return null;
  const stale = BUSY.has(f.status) && Date.now() - new Date(f.updated_at).getTime() > 15 * 60 * 1000;
  if (stale) return <span className="pill warn">Stalled – re-index</span>;
  if (f.status === "error") return <span className="pill err">Couldn&apos;t read</span>;
  return <span className="pill accent"><span className="spin" />{String(f.step || "Reading…").slice(0, 40)}</span>;
}
function Cover({ f }: { f: FileRow }) {
  return (
    <div className="cover">
      {f.cover_url ? <img src={f.cover_url} alt="" loading="lazy" /> : <div className="ph"><b>{initials(f.brand || f.title || f.name)}</b></div>}
      <div style={{ position: "absolute", left: 10, top: 10 }}><StatusPill f={f} /></div>
    </div>
  );
}

function FilterBar({ files, filters, setFilters }: { files: FileRow[]; filters: Filters; setFilters: (f: Filters) => void }) {
  const count = (fn: (f: FileRow) => string) => { const m = new Map<string, number>(); files.forEach(f => { const v = fn(f); if (v) m.set(v, (m.get(v) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const cats = count(f => f.category || "Other"), brands = count(f => f.brand);
  const Sel = ({ k, label, opts }: { k: keyof Filters; label: string; opts: [string, number | null][] }) => (
    <select className={"chip" + (filters[k] ? " on" : "")} aria-label={label} value={filters[k]} onChange={e => setFilters({ ...filters, [k]: e.target.value })}>
      <option value="">{label}</option>{opts.map(([v, n]) => <option key={v} value={v}>{n != null ? `${v} (${n})` : v}</option>)}
    </select>
  );
  const any = filters.cat || filters.brand || filters.format || filters.kind;
  return (
    <div className="filters">
      <span className="lab">Filter</span>
      {cats.length ? <Sel k="cat" label="All categories" opts={cats} /> : null}
      {brands.length ? <Sel k="brand" label="All brands" opts={brands} /> : null}
      <Sel k="format" label="Any frame format" opts={FORMATS.map(f => [f, null])} />
      {filters.kind ? <button className="chip on" onClick={() => setFilters({ ...filters, kind: "" })}>Components &amp; buttons ✕</button> : null}
      {any ? <button className="chip" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button> : null}
    </div>
  );
}

function Home({ files, filters, setFilters, openFile, onAdd }: { files: FileRow[]; filters: Filters; setFilters: (f: Filters) => void; openFile: (k: string) => void; onAdd: () => void }) {
  if (!files.length) return (
    <div className="empty">
      <h2 className="serif">Start the library</h2>
      <p>Paste a Figma link. The app reads every page and frame, all the text inside them, the formats (reels, posts, decks), and writes a clear summary you can search.</p>
      <button className="btn primary" onClick={onAdd}>Add your first Figma file</button>
    </div>
  );
  const shown = files.filter(f => (!filters.cat || (f.category || "Other") === filters.cat) && (!filters.brand || f.brand === filters.brand));
  return (
    <>
      <FilterBar files={files} filters={filters} setFilters={setFilters} />
      {CATEGORIES.map(c => {
        const list = shown.filter(f => (CATEGORIES.includes(f.category) ? f.category : "Other") === c);
        if (!list.length) return null;
        return (
          <div key={c}>
            <div className="group"><h2 className="serif">{c}</h2><span>{list.length} {list.length === 1 ? "file" : "files"}</span></div>
            <div className="grid">
              {list.map(f => (
                <div key={f.key} className="card" tabIndex={0} onClick={() => openFile(f.key)} onKeyDown={e => { if (e.key === "Enter") openFile(f.key); }}>
                  <Cover f={f} />
                  <div className="body">
                    <h3>{f.title || f.name || "Untitled file"}</h3>
                    <div className="nums"><span className="num-chip">{f.page_count || 0} pages</span><span className="num-chip">{f.frame_count || 0} frames</span>{f.updated_at ? <span className="num-chip">{timeAgo(f.updated_at)}</span> : null}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {!shown.length ? <div className="empty">No files match these filters.</div> : null}
    </>
  );
}

function Results({ q, results, searching, filters, setFilters, files, openFile }: { q: string; results: any; searching: boolean; filters: Filters; setFilters: (f: Filters) => void; files: FileRow[]; openFile: (k?: string, p?: string, f?: string) => void }) {
  const terms = tokens(q);
  const r = results || { files: [], pages: [], frames: [], total: 0 };
  const Link = ({ url, label }: { url: string; label: string }) => <a className="btn sm" href={url} target="_blank" rel="noopener" onClick={e => e.stopPropagation()}>{label}</a>;
  return (
    <>
      <FilterBar files={files} filters={filters} setFilters={setFilters} />
      <div style={{ margin: "16px 0 0", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <h2 className="serif" style={{ margin: 0, fontSize: 32 }}>{q.trim() ? <>Results for “{q.trim()}”</> : filters.kind ? "Components & buttons" : "Frames by format"}</h2>
        <span className="muted">{r.total} matches</span>
        {searching ? <span className="pill"><span className="spin" />Searching…</span> : null}
      </div>
      {results && !r.total && !searching ? <div className="empty"><p>Nothing matched. Try fewer words, a brand name, or ask in plain words.</p></div> : null}
      {r.files.length ? <div className="res-sec"><h4>Files</h4>{r.files.map((f: any) => (
        <div className="res" key={f.key}><div className="ic">FILE</div>
          <div className="main"><div className="path" onClick={() => openFile(f.key)}>{[f.brand, f.category].filter(Boolean).join(" · ")}</div>
            <div className="t" style={{ cursor: "pointer" }} onClick={() => openFile(f.key)}><Hl text={f.title} terms={terms} /></div>
            {f.summary ? <div className="d"><Hl text={snippet(f.summary, terms, 200)} terms={terms} /></div> : null}</div>
          <div className="acts"><button className="btn sm" onClick={() => openFile(f.key)}>View</button><Link url={f.url} label="Figma ↗" /></div></div>))}</div> : null}
      {r.pages.length ? <div className="res-sec"><h4>Pages</h4>{r.pages.map((p: any) => (
        <div className="res" key={p.fileKey + p.pageId}><div className="ic">PAGE</div>
          <div className="main"><div className="path" onClick={() => openFile(p.fileKey, p.pageId)}>{p.fileTitle}</div>
            <div className="t"><Hl text={p.name} terms={terms} />{p.purpose ? <span className="pill" style={{ marginLeft: 8 }}>{p.purpose}</span> : null}</div>
            {p.summary ? <div className="d"><Hl text={snippet(p.summary, terms, 200)} terms={terms} /></div> : null}</div>
          <div className="acts"><button className="btn sm" onClick={() => openFile(p.fileKey, p.pageId)}>View</button><Link url={p.url} label="Figma ↗" /></div></div>))}</div> : null}
      {r.frames.length ? <div className="res-sec"><h4>Frames{r.frames.length >= 60 ? " (top 60)" : ""}</h4>{r.frames.map((f: any) => {
        const snip = terms.length && f.text && terms.some(t => f.text.toLowerCase().includes(t)) ? snippet(f.text, terms) : "";
        return (
          <div className="res" key={f.fileKey + f.frameId}><div className="ic">{f.format ? f.format.split(" ")[0] : "FRM"}</div>
            <div className="main"><div className="path" onClick={() => openFile(f.fileKey, f.pageId, f.frameId)}>{f.fileTitle}  ›  {f.pageName}{f.section ? "  ›  " + f.section : ""}</div>
              <div className="t"><Hl text={f.name} terms={terms} /></div>
              {f.desc ? <div className="d"><Hl text={f.desc} terms={terms} /></div> : null}
              {snip ? <div className="snip">“<Hl text={snip} terms={terms} />”</div> : null}</div>
            <div className="acts"><button className="btn sm" onClick={() => openFile(f.fileKey, f.pageId, f.frameId)}>View</button><Link url={f.url} label="Figma ↗" /></div></div>);
      })}</div> : null}
    </>
  );
}

function friendlyError(e?: string) {
  const t = String(e || "");
  if (/credit card|ai-gateway|AI Gateway/i.test(t)) return "Summaries are paused until AI billing is set up in Vercel.";
  if (/rate|429/i.test(t)) return "Figma is busy right now. Try again in a minute.";
  if (/403|404|access/i.test(t)) return "This Figma account can't open the file.";
  return "Couldn't finish reading this file.";
}

function FileView({ fileKey, focus, onBack, onTag, say, reload, figmaConnected }: { fileKey: string; focus: any; onBack: () => void; onTag: (t: string) => void; say: (t: string) => void; reload: () => void; figmaConnected: boolean }) {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<Set<string>>(new Set(focus?.page ? [focus.page] : []));
  const [editing, setEditing] = useState(false);
  const [more, setMore] = useState(false);
  const [armed, setArmed] = useState(false);
  const load = useCallback(() => api("/api/files/" + fileKey).then(setData).catch(e => setErr(e.message)), [fileKey]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (data?.file && BUSY.has(data.file.status)) { const t = setInterval(load, 6000); return () => clearInterval(t); } }, [data, load]);
  useEffect(() => { if (focus?.frame && data) setTimeout(() => document.querySelector(`[data-fid="${CSS.escape(focus.frame)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 300); }, [focus, data]);
  if (err) return <><button className="back" onClick={onBack}>← All files</button><div className="empty">{err}</div></>;
  if (!data) return <div className="empty"><div className="spin" style={{ margin: "0 auto 12px", width: 22, height: 22 }} />Loading…</div>;
  const f = data.file, pages: any[] = data.pages;
  const busy = BUSY.has(f.status);
  const frames = pages.reduce((n, p) => n + arr(p.frames).length, 0) || f.frame_count || 0;
  const reindex = async () => { setMore(false); try { await api(`/api/files/${f.key}/reindex`, { method: "POST" }); say("Re-indexing " + (f.title || f.name)); load(); reload(); } catch (e: any) { say(e.message); } };
  const remove = async () => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3500); return; } await api("/api/files/" + f.key, { method: "DELETE" }); say("Removed from library"); reload(); onBack(); };
  const aside = f.start_here || arr(f.contents).length || arr(f.tags).length;
  return (
    <div className="fv">
      <button className="back" onClick={onBack}>← All files</button>

      <section className="fv-head">
        <div className="fv-cover">{f.cover_url ? <img src={f.cover_url} alt="" /> : <div className="ph"><b>{initials(f.brand || f.title || f.name)}</b></div>}</div>
        <div className="fv-info">
          <div className="fv-eyebrow">{[f.brand, f.category || "Uncategorised"].filter(Boolean).join(" · ")}</div>
          <h1>{f.title || f.name || "Untitled file"}</h1>
          {f.summary ? <p className="fv-sum">{f.summary}</p> : null}
          <div className="fv-meta">
            <span><b>{f.page_count || pages.length}</b> pages</span>
            <span><b>{frames}</b> frames</span>
            <span>Updated {timeAgo(f.updated_at)}</span>
          </div>
          {busy ? <div className="fv-status"><span className="spin" />{f.step || "Reading…"}</div> : null}
          {f.status === "error" ? (
            <div className="fv-status err" title={f.error || ""}>
              <i />{friendlyError(f.error)}
              {figmaConnected ? <button onClick={reindex}>Try again</button> : null}
            </div>
          ) : null}
          <div className="fv-actions">
            <a className="btn primary" href={nodeLink(f.kind, f.key)} target="_blank" rel="noopener">Open in Figma ↗</a>
            <div className="menu">
              <button className="btn icon" aria-label="More actions" onClick={() => setMore(m => !m)}>⋯</button>
              {more ? (
                <div className="menu-pop left" onMouseLeave={() => { setMore(false); setArmed(false); }}>
                  <button disabled={busy || !figmaConnected} onClick={reindex}>{busy ? "Indexing…" : "Re-index"}</button>
                  <button onClick={() => { setEditing(true); setMore(false); }}>Edit details</button>
                  <button className="danger" onClick={remove}>{armed ? "Tap again to remove" : "Remove from library"}</button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {editing ? <div className="fv-edit"><EditPanel f={f} onDone={() => { setEditing(false); load(); reload(); say("Saved"); }} onCancel={() => setEditing(false)} /></div> : null}

      <div className={"fv-body" + (aside ? "" : " solo")}>
        <section>
          <h2 className="fv-h">Pages{pages.length ? <span>Frames</span> : null}</h2>
          {!pages.length ? <div className="empty">{busy ? "Pages will appear here once the file has been read." : "No pages with frames were found in this file."}</div> : (
            <div className="fv-pages">
              {pages.map((p, i) => {
                const isOpen = open.has(p.page_id);
                return (
                  <div key={p.page_id} className={"fv-page" + (isOpen ? " open" : "")}>
                    <button className="fv-row" onClick={() => setOpen(s => { const n = new Set(s); n.has(p.page_id) ? n.delete(p.page_id) : n.add(p.page_id); return n; })}>
                      <span className="n">{String(i + 1).padStart(2, "0")}</span>
                      <span className="t"><b>{p.name}</b>{p.summary ? <small>{p.summary}</small> : null}</span>
                      <span className="c">{arr(p.frames).length}</span>
                      <span className="chev">›</span>
                    </button>
                    {isOpen ? (
                      <div className="fv-pb">
                        <a className="fv-link" href={nodeLink(f.kind, f.key, p.page_id)} target="_blank" rel="noopener">Open this page in Figma ↗</a>
                        <div className="frames">{arr(p.frames).map((fr: any) => <FrameCard key={fr.frame_id} file={f} fr={fr} hl={focus?.frame === fr.frame_id} onTag={onTag} say={say} />)}</div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="fv-side">
          {f.start_here ? <div className="fv-block"><h3>Start here</h3><p>{f.start_here}</p></div> : null}
          {arr(f.contents).length ? <div className="fv-block"><h3>What&apos;s inside</h3><ul>{arr(f.contents).map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></div> : null}
          {arr(f.tags).length ? <div className="fv-block"><h3>Keywords</h3><div className="tags">{arr(f.tags).map((t: string) => <button key={t} className="tag" onClick={() => onTag(t)}>{t}</button>)}</div></div> : null}
          <Notes f={f} say={say} />
        </aside>
      </div>
    </div>
  );
}

function FrameCard({ file, fr, hl, onTag, say }: { file: any; fr: any; hl: boolean; onTag: (t: string) => void; say: (t: string) => void }) {
  const [thumb, setThumb] = useState<string>(fr.thumb || "");
  const [loading, setLoading] = useState(false);
  const fmt = fr.format || formatOf(fr.w, fr.h);
  return (
    <div className={"frame" + (hl ? " hl" : "")} data-fid={fr.frame_id}>
      {thumb ? <div className="prev"><img src={thumb} alt={"Preview of " + fr.name} loading="lazy" /></div> : null}
      <div className="meta">{fmt ? <span className="pill">{fmt}</span> : null}{fr.w ? <span>{fr.w}×{fr.h}</span> : null}{fr.section ? <span>in {fr.section}</span> : null}</div>
      <div className="fn">{fr.name || "Untitled frame"}</div>
      {fr.descr ? <div className="fd">{fr.descr}</div> : null}
      {arr(fr.keywords).length ? <div className="tags">{arr(fr.keywords).slice(0, 6).map((k: string) => <button key={k} className="tag" onClick={() => onTag(k)}>{k}</button>)}</div> : null}
      {arr(fr.texts).length ? <div className="ft" title={arr(fr.texts).join(" · ")}>“{arr(fr.texts).slice(0, 6).join(" · ")}”</div> : null}
      <div className="fa">
        <a className="btn sm" href={nodeLink(file.kind, file.key, fr.frame_id)} target="_blank" rel="noopener">Open ↗</a>
        {!thumb ? <button className="btn sm" disabled={loading} onClick={async () => { setLoading(true); try { const j = await api("/api/preview", { method: "POST", body: JSON.stringify({ key: file.key, frameId: fr.frame_id }) }); setThumb(j.url); } catch (e: any) { say(e.message); } setLoading(false); }}>{loading ? "Loading…" : "Preview"}</button> : null}
      </div>
    </div>
  );
}

function EditPanel({ f, onDone, onCancel }: { f: any; onDone: () => void; onCancel: () => void }) {
  const [v, setV] = useState({ title: f.title || f.name || "", brand: f.brand || "", campaign: f.campaign || "", category: f.category || "Other", tags: arr(f.tags).join(", ") });
  const [saving, setSaving] = useState(false);
  return (
    <div className="panel"><h3>Edit details</h3>
      {(["title", "brand", "campaign"] as const).map(k => <div className="field" key={k}><label>{k === "brand" ? "Brand / client" : k[0].toUpperCase() + k.slice(1)}</label><input value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></div>)}
      <div className="field"><label>Category</label><select value={v.category} onChange={e => setV({ ...v, category: e.target.value })}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></div>
      <div className="field"><label>Keywords (comma separated)</label><input value={v.tags} onChange={e => setV({ ...v, tags: e.target.value })} /></div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button className="btn sm ghost" onClick={onCancel}>Cancel</button>
        <button className="btn primary sm" disabled={saving} onClick={async () => { setSaving(true); await api("/api/files/" + f.key, { method: "PATCH", body: JSON.stringify({ ...v, tags: v.tags.split(",") }) }); onDone(); }}>Save</button>
      </div>
    </div>
  );
}

function Notes({ f, say }: { f: any; say: (t: string) => void }) {
  const [text, setText] = useState(f.notes || "");
  const [saved, setSaved] = useState(f.notes || "");
  const [state, setState] = useState(f.notes_at ? "Updated " + timeAgo(f.notes_at) : "");
  const save = async () => {
    if (text === saved) return;
    setState("Saving…");
    try { await api("/api/files/" + f.key, { method: "PATCH", body: JSON.stringify({ notes: text }) }); setSaved(text); setState("Saved"); } catch (e: any) { setState(""); say(e.message); }
  };
  return (
    <div className="fv-block"><h3>Team notes {state ? <span>{state}</span> : null}</h3>
      <textarea className="fv-notes" placeholder="Who owns this, which version is final, what it's for…" value={text} onChange={e => setText(e.target.value)} onBlur={save} />
    </div>
  );
}

function AddModal({ onClose, files, figmaConnected, onAdded, openFile }: { onClose: () => void; files: FileRow[]; figmaConnected: boolean; onAdded: () => void; openFile: (k: string) => void }) {
  const [links, setLinks] = useState(""); const [hint, setHint] = useState(""); const [msg, setMsg] = useState(""); const [mine, setMine] = useState<string[]>([]); const [busy, setBusy] = useState(false);
  const queue = useMemo(() => mine.map(k => files.find(f => f.key === k)).filter(Boolean) as FileRow[], [mine, files]);
  return (
    <div className="scrim show" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true">
        <button className="x" onClick={onClose} aria-label="Close">×</button>
        <h2 className="serif">Add Figma files</h2>
        <p className="sub">Paste one or more Figma links, one per line. Each file is read page by page and frame by frame with your Figma access, summarised, and saved to the shared library. You can close this window; it keeps going in the background.</p>
        {!figmaConnected ? <div className="connect" style={{ marginBottom: 12 }}><div className="grow"><b>Connect Figma first</b><span>Files are read with your own Figma access.</span></div><a className="btn primary" href="/api/auth/figma/start">Connect Figma</a></div> : null}
        <textarea className="links" value={links} onChange={e => setLinks(e.target.value)} placeholder={"https://www.figma.com/design/AbC123…/Brand-Campaign-Pitch\nhttps://www.figma.com/design/XyZ789…/Reels-Storyboard"} />
        <div className="field" style={{ marginTop: 12 }}><label>Optional context (brand, campaign, anything that helps)</label><input value={hint} onChange={e => setHint(e.target.value)} placeholder="e.g. Brand: Nykaa · Diwali 2026 campaign" /></div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center" }}>
          <span className="muted" style={{ fontSize: 13, flex: 1 }}>{msg}</span>
          <button className="btn primary" disabled={busy || !figmaConnected} onClick={async () => {
            const list = links.split(/[\n,\s]+/).map(s => s.trim()).filter(Boolean);
            if (!list.length) { setMsg("Paste at least one Figma link."); return; }
            setBusy(true);
            try { const j = await api("/api/files", { method: "POST", body: JSON.stringify({ links: list, hint }) });
              setMine(m => [...new Set([...m, ...j.added])]); setLinks(""); setMsg(j.skipped.length ? `${j.skipped.length} line(s) skipped – not Figma file links.` : ""); onAdded();
            } catch (e: any) { setMsg(e.message); }
            setBusy(false);
          }}>Read &amp; save</button>
        </div>
        <div className="queue">{queue.map(f => (
          <div className="qi" key={f.key}>
            {BUSY.has(f.status) ? <span className="spin" style={{ color: "var(--sun-deep)" }} /> : f.status === "ready" ? <span style={{ color: "var(--leaf)" }}>✓</span> : <span style={{ color: "var(--err)" }}>!</span>}
            <div className="n">{f.title || f.name}</div>
            <div className="s">{f.status === "error" ? f.error?.slice(0, 90) : f.status === "ready" ? "Saved to library" : f.step}</div>
            {f.status === "ready" ? <button className="btn sm" onClick={() => openFile(f.key)}>View</button> : null}
          </div>))}</div>
      </div>
    </div>
  );
}

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 86400) return Math.round(s / 3600) + " h ago";
  return Math.round(s / 86400) + " d ago";
}

function TeamModal({ onClose }: { onClose: () => void }) {
  const [people, setPeople] = useState<any[] | null>(null); const [err, setErr] = useState("");
  useEffect(() => { api("/api/team").then(r => setPeople(r.people)).catch(e => setErr(e.message)); }, []);
  return (
    <div className="scrim show" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true">
        <button className="x" onClick={onClose} aria-label="Close">×</button>
        <h2 className="serif">Team</h2>
        <p className="sub">{people ? `${people.length} ${people.length === 1 ? "person has" : "people have"} signed in.` : "Everyone who has signed in to the library."}</p>
        {err ? <p className="sub">{err}</p> : !people ? <p className="sub">Loading…</p> : (
          <div className="team-list">
            {people.map(p => (
              <div key={p.email} className="team-row">
                {p.image ? <img src={p.image} alt="" /> : <span className="av">{initials(p.name || p.email)}</span>}
                <div className="who"><b>{p.name || p.email}</b><span>{p.email}</span></div>
                <div className="meta">
                  <span className={"pill " + (p.figma_connected ? "ok" : "no")}>{p.figma_connected ? "Figma connected" : "Figma not connected"}</span>
                  <span>Active {ago(p.last_seen_at)} · {p.files_added} {p.files_added === 1 ? "file" : "files"} added</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AskModal({ onClose }: { onClose: () => void }) {
  const [log, setLog] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [input, setInput] = useState(""); const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [log]);
  const ask = async (text: string) => {
    if (!text.trim() || busy) return;
    const next = [...log, { role: "user" as const, content: text }];
    setLog([...next, { role: "assistant", content: "" }]); setInput(""); setBusy(true);
    try {
      const r = await fetch("/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      if (!r.ok || !r.body) throw new Error("Couldn't reach Claude right now.");
      const reader = r.body.getReader(); const dec = new TextDecoder(); let acc = "";
      for (;;) { const { done, value } = await reader.read(); if (done) break; acc += dec.decode(value, { stream: true }); setLog([...next, { role: "assistant", content: acc }]); }
      if (!acc) setLog([...next, { role: "assistant", content: "I couldn't find an answer." }]);
    } catch (e: any) { setLog([...next, { role: "assistant", content: e.message }]); }
    setBusy(false);
  };
  return (
    <div className="scrim show" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true">
        <button className="x" onClick={onClose} aria-label="Close">×</button>
        <h2 className="serif">Ask the library</h2>
        <p className="sub">Ask in plain words. Claude searches every indexed file, page and frame and points you to the right place.</p>
        {!log.length ? <div className="sugg">{["Which files are pitch decks?", "Show me reel storyboards", "Where are the brand guidelines?", "What did we make for skincare brands?"].map(s => <button key={s} className="tag" onClick={() => ask(s)}>{s}</button>)}</div> : null}
        <div className="ask-log" ref={box}>{log.map((m, i) => <div key={i} className={"msg " + (m.role === "user" ? "u" : "a")}>{m.role === "assistant" ? (m.content ? <MdLinks text={m.content} /> : "Thinking…") : m.content}</div>)}</div>
        <form className="askbar" onSubmit={e => { e.preventDefault(); ask(input); }}>
          <input value={input} onChange={e => setInput(e.target.value)} placeholder="Where is the latest pitch deck for skincare brands?" autoComplete="off" />
          <button className="btn primary" type="submit" disabled={busy}>Ask</button>
        </form>
      </div>
    </div>
  );
}
