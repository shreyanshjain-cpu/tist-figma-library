import { q } from "./db";
import { formatOf, nodeLink } from "./format";

export function tokens(s: string) { return String(s || "").toLowerCase().replace(/[“”"]/g, " ").split(/\s+/).filter(Boolean).slice(0, 8); }
function scoreFields(terms: string[], fields: [string | null | undefined, number][]) {
  let total = 0;
  for (const t of terms) {
    let best = 0;
    for (const [txt, w] of fields) {
      if (!txt) continue;
      const s = txt.toLowerCase(), i = s.indexOf(t);
      if (i >= 0) { let sc = w; if (i === 0 || /\W/.test(s[i - 1])) sc *= 1.5; if (sc > best) best = sc; }
    }
    if (!best) return 0;
    total += best;
  }
  return total;
}
function ownHits(terms: string[], texts: (string | null | undefined)[]) {
  const hay = texts.filter(Boolean).join(" \u0001 ").toLowerCase();
  let n = 0; for (const t of terms) if (hay.includes(t)) n++;
  return n;
}
const arr = (v: any): any[] => Array.isArray(v) ? v : [];

export type SearchOpts = { q?: string; format?: string; kind?: string; cat?: string; brand?: string; limit?: number };

export async function searchLibrary(o: SearchOpts) {
  const terms = tokens(o.q || "");
  const params: any[] = []; const where: string[] = [`status = 'ready'`];
  if (o.cat) { params.push(o.cat); where.push(`coalesce(category,'Other') = $${params.length}`); }
  if (o.brand) { params.push(o.brand); where.push(`brand = $${params.length}`); }
  const files = await q<any>(`select key, kind, name, title, brand, campaign, category, summary, tags, contents, notes, cover_url from files where ${where.join(" and ")}`, params);
  const fmap = new Map(files.map(f => [f.key, f]));
  const keys = files.map(f => f.key);
  const out = { files: [] as any[], pages: [] as any[], frames: [] as any[], total: 0 };
  if (!keys.length || (!terms.length && !o.format && !o.kind)) return out;

  // files
  if (terms.length && !o.format && !o.kind) {
    for (const f of files) {
      const s = scoreFields(terms, [[f.title || f.name, 6], [f.brand, 5], [f.campaign, 5], [f.category, 3], [arr(f.tags).join(" "), 4], [f.summary, 2], [arr(f.contents).join(" "), 2], [f.notes, 3]]);
      if (s) out.files.push({ key: f.key, title: f.title || f.name, brand: f.brand, category: f.category, summary: f.summary, url: nodeLink(f.kind, f.key), s });
    }
    const pages = await q<any>(`select file_key, page_id, name, purpose, summary, notes from pages where file_key = any($1::text[])`, [keys]);
    for (const p of pages) {
      const own = ownHits(terms, [p.name, p.purpose, p.summary, arr(p.notes).join(" ")]);
      if (!own) continue;
      const f = fmap.get(p.file_key);
      const s = scoreFields(terms, [[p.name, 5], [p.purpose, 4], [p.summary, 3], [arr(p.notes).join(" "), 2], [f?.title || f?.name, 1], [f?.brand, 1]]);
      if (s) out.pages.push({ fileKey: p.file_key, fileTitle: f?.title || f?.name, pageId: p.page_id, name: p.name, purpose: p.purpose, summary: p.summary, url: nodeLink(f?.kind, p.file_key, p.page_id), s: s + own * 4 });
    }
  }

  // frames: candidates must match on their own content
  const fp: any[] = [keys]; const fw: string[] = [`fr.file_key = any($1::text[])`];
  if (o.format) { fp.push(o.format); fw.push(`fr.format = $${fp.length}`); }
  if (o.kind === "component") fw.push(`fr.is_component`);
  if (terms.length) {
    const ors = terms.map(t => { fp.push(`%${t}%`); const i = fp.length; return `(lower(fr.name) like $${i} or lower(fr.descr) like $${i} or lower(fr.text_blob) like $${i} or lower(fr.keywords::text) like $${i} or lower(coalesce(fr.section,'')) like $${i})`; });
    fw.push(`(${ors.join(" or ")})`);
  }
  const frames = await q<any>(`select fr.file_key, fr.page_id, fr.frame_id, fr.name, fr.type, fr.section, fr.w, fr.h, fr.format, fr.descr, fr.keywords, fr.text_blob, fr.is_component, p.name as page_name
     from frames fr left join pages p on p.file_key = fr.file_key and p.page_id = fr.page_id where ${fw.join(" and ")} limit 4000`, fp);
  for (const fr of frames) {
    const f = fmap.get(fr.file_key);
    let s = 1;
    if (terms.length) {
      const own = ownHits(terms, [fr.name, fr.descr, arr(fr.keywords).join(" "), fr.text_blob, fr.section]);
      s = own ? scoreFields(terms, [[fr.name, 6], [fr.descr, 4], [arr(fr.keywords).join(" "), 5], [fr.text_blob, 3], [fr.section, 2], [fr.page_name, 1.5], [f?.title || f?.name, 1], [f?.brand, 1.5], [arr(f?.tags).join(" "), 1]]) : 0;
      if (s) s += own * 5;
    }
    if (s) out.frames.push({ fileKey: fr.file_key, fileTitle: f?.title || f?.name, pageId: fr.page_id, pageName: fr.page_name, frameId: fr.frame_id, name: fr.name, section: fr.section,
      w: fr.w, h: fr.h, format: fr.format || formatOf(fr.w, fr.h), desc: fr.descr, keywords: arr(fr.keywords), text: fr.text_blob, isComponent: fr.is_component, url: nodeLink(f?.kind, fr.file_key, fr.frame_id), s });
  }
  out.files.sort((a, b) => b.s - a.s); out.pages.sort((a, b) => b.s - a.s); out.frames.sort((a, b) => b.s - a.s);
  out.total = out.files.length + out.pages.length + out.frames.length;
  const lim = o.limit || 60;
  out.files = out.files.slice(0, 10); out.pages = out.pages.slice(0, 12); out.frames = out.frames.slice(0, lim);
  return out;
}

const GENERIC = /^(frame|desktop|iphone|android|group|rectangle|component|instance|section|page|untitled)\b[\s\-_]*\d*/i;
export const FORMAT_LABEL: Record<string, string> = { "Mobile screen": "mobile frames", "Desktop screen": "web / desktop frames", "Web page": "web pages", "9:16 Vertical": "reels & stories (9:16)",
  "4:5 Portrait": "feed posts (4:5)", "1:1 Square": "square posts (1:1)", "16:9 Landscape": "16:9 slides & video", "4:3 Deck": "deck slides (4:3)", "A4 / Print": "print / A4 pages" };

/** Data for the live suggestions under the hero search. */
export async function suggest(raw: string) {
  const query = String(raw || "").trim();
  const terms = tokens(query);
  const vocab = async (like: string | null, limit: number) => {
    const p = like ? [like] : [];
    const w = like ? `where lower(t) like $1` : "";
    return q<{ t: string; n: number }>(`select t, sum(n)::int as n from (
        select jsonb_array_elements_text(keywords) as t, 1 as n from frames
        union all select jsonb_array_elements_text(tags), 2 from files where status = 'ready'
        union all select brand, 3 from files where status = 'ready' and coalesce(brand,'') <> ''
        union all select name, 1 from pages
        union all select section, 1 from frames where coalesce(section,'') <> ''
      ) v ${w} group by t order by n desc limit ${limit * 3}`, p).then(rows => rows.filter(r => r.t && r.t.length >= 2 && r.t.length <= 40 && !GENERIC.test(r.t)).slice(0, limit));
  };
  if (!terms.length) {
    const fc = await q<{ format: string; n: number }>(`select format, count(*)::int as n from frames fr join files f on f.key = fr.file_key and f.status = 'ready' group by format order by n desc`);
    return { types: fc.filter(r => FORMAT_LABEL[r.format]).slice(0, 6).map(r => ({ format: r.format, label: FORMAT_LABEL[r.format], n: r.n })), popular: (await vocab(null, 8)).map(r => r.t) };
  }
  const r = await searchLibrary({ q: query, limit: 4000 });
  const fc = new Map<string, number>(); let comp = 0;
  for (const x of r.frames) { if (FORMAT_LABEL[x.format]) fc.set(x.format, (fc.get(x.format) || 0) + 1); if (x.isComponent) comp++; }
  const last = terms[terms.length - 1];
  const words = (await vocab(`%${last}%`, 12)).filter(v => v.t.toLowerCase() !== query.toLowerCase())
    .sort((a, b) => (Number(b.t.toLowerCase().startsWith(query.toLowerCase())) - Number(a.t.toLowerCase().startsWith(query.toLowerCase()))) || b.n - a.n).slice(0, 5).map(v => v.t);
  return {
    scopes: [...fc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([format, n]) => ({ format, label: FORMAT_LABEL[format], n })),
    components: comp,
    words,
    jump: { files: r.files.slice(0, 1), frames: r.frames.slice(0, 4) },
  };
}
