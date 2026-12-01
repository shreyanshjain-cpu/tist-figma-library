import { put } from "@vercel/blob";
import { q } from "./db";
import { fileOutline, readPage, renderUrls, tokenFor, FigmaAuthError, FigmaRateLimit, type RawFrame } from "./figma";
import { summarisePage, summariseFile } from "./ai";
import { formatOf, isComponentLike } from "./format";

const LEASE_SECONDS = 280;
const BUDGET_MS = 200_000; // stop taking new work after ~200s; the next tick continues

type Job = { id: number; file_key: string; user_id: string; phase: string; cursor: number; pages: { id: string; name: string }[] };

async function setStep(key: string, step: string, extra: Record<string, any> = {}) {
  const cols = Object.keys(extra);
  const sets = cols.map((c, i) => `${c} = $${i + 3}`).join(", ");
  await q(`update files set step = $2, updated_at = now()${sets ? ", " + sets : ""} where key = $1`, [key, step, ...cols.map(c => extra[c])]);
}

/** Claims the next job that is queued, or running with an expired lease. */
async function claim(fileKey?: string): Promise<Job | null> {
  const rows = await q<Job>(
    `update jobs set status = 'running', lease_until = now() + interval '${LEASE_SECONDS} seconds', attempts = attempts + 1, updated_at = now()
     where id = (
       select id from jobs where status in ('queued','running') and (lease_until is null or lease_until < now())
       ${fileKey ? "and file_key = $1" : ""}
       order by created_at limit 1 for update skip locked)
     returning id, file_key, user_id, phase, cursor, pages`, fileKey ? [fileKey] : []);
  return rows[0] || null;
}

async function cacheImage(url: string, path: string) {
  if (!process.env.BLOB_READ_WRITE_TOKEN || !url) return url || null;
  const res = await fetch(url);
  if (!res.ok) return null;
  const blob = await res.blob();
  const out = await put(path, blob, { access: "public", addRandomSuffix: true, contentType: blob.type || "image/png" });
  return out.url;
}

/** Runs one job for up to ~200 seconds. Returns true when more work remains. */
export async function tick(fileKey?: string): Promise<boolean> {
  const job = await claim(fileKey);
  if (!job) return false;
  const started = Date.now();
  const key = job.file_key;
  try {
    const token = await tokenFor(job.user_id);
    const [file] = await q<any>(`select name, hint from files where key = $1`, [key]);
    if (!file) { await q(`update jobs set status = 'done' where id = $1`, [job.id]); return false; }

    if (job.phase === "list") {
      await setStep(key, "Listing pages", { status: "reading" });
      const o = await fileOutline(token, key);
      job.pages = o.pages;
      await q(`update jobs set phase = 'pages', cursor = 0, pages = $2 where id = $1`, [job.id, JSON.stringify(o.pages)]);
      await setStep(key, `Reading ${o.pages.length} pages`, { name: o.name || file.name, page_count: o.pages.length, figma_last_modified: o.lastModified, indexed_with: job.user_id });
      if (o.thumbnailUrl) {
        const cover = await cacheImage(o.thumbnailUrl, `covers/${key}.png`).catch(() => null);
        if (cover) await q(`update files set cover_url = $2 where key = $1`, [key, cover]);
      }
      job.phase = "pages"; job.cursor = 0;
    }

    if (job.phase === "pages") {
      const [f2] = await q<any>(`select name, hint from files where key = $1`, [key]);
      while (job.cursor < job.pages.length && Date.now() - started < BUDGET_MS) {
        const pg = job.pages[job.cursor];
        await setStep(key, `Reading page ${job.cursor + 1} of ${job.pages.length}`, { status: "summarising" });
        const { frames, notes } = await readPage(token, key, pg.id);
        await q(`delete from frames where file_key = $1 and page_id = $2`, [key, pg.id]);
        if (frames.length) {
          let sum = { summary: "", purpose: "", descs: new Map<string, { desc: string; keywords: string[] }>() };
          try { sum = await summarisePage(f2.name || key, f2.hint || "", pg.name, frames, notes); } catch (e) { console.error("summarisePage", e); }
          await q(`insert into pages(file_key, page_id, name, ord, summary, purpose, notes, frame_count) values ($1,$2,$3,$4,$5,$6,$7,$8)
                   on conflict (file_key, page_id) do update set name = excluded.name, ord = excluded.ord, summary = excluded.summary,
                   purpose = excluded.purpose, notes = excluded.notes, frame_count = excluded.frame_count`,
            [key, pg.id, pg.name, job.cursor, sum.summary, sum.purpose, JSON.stringify(notes), frames.length]);
          await insertFrames(key, pg.id, frames, sum.descs);
        } else {
          await q(`delete from pages where file_key = $1 and page_id = $2`, [key, pg.id]);
        }
        job.cursor++;
        await q(`update jobs set cursor = $2 where id = $1`, [job.id, job.cursor]);
      }
      if (job.cursor >= job.pages.length) {
        // drop pages that no longer exist in Figma
        const ids = job.pages.map(p => p.id);
        await q(`delete from pages where file_key = $1 and not (page_id = any($2::text[]))`, [key, ids]);
        await q(`delete from frames where file_key = $1 and not (page_id = any($2::text[]))`, [key, ids]);
        await q(`update jobs set phase = 'card' where id = $1`, [job.id]);
        job.phase = "card";
      }
    }

    if (job.phase === "card" && Date.now() - started < BUDGET_MS) {
      await setStep(key, "Writing the library card");
      const [f3] = await q<any>(`select name, hint, edited_at from files where key = $1`, [key]);
      const pages = await q<any>(`select page_id, name, purpose, summary from pages where file_key = $1 order by ord`, [key]);
      const frames = await q<any>(`select page_id, frame_id as id, name, type, section, w, h, texts from frames where file_key = $1 order by ord`, [key]);
      if (!frames.length) throw new Error("No frames were found on any page. If this is a FigJam board or only loose layers, try another file.");
      const byPage = pages.map(p => ({ ...p, frames: frames.filter(f => f.page_id === p.page_id) as RawFrame[] }));
      const meta = await summariseFile(f3.name || key, f3.hint || "", byPage);
      const keepManual = !!f3.edited_at;
      await q(`update files set status = 'ready', step = '', error = '', summary = $2, start_here = $3, contents = $4, frame_count = $5,
               title = case when $10 then title else $6 end, brand = case when $10 then brand else $7 end,
               campaign = case when $10 then campaign else $8 end, category = case when $10 then category else $9 end,
               tags = case when $10 then tags else $11 end, updated_at = now() where key = $1`,
        [key, meta.summary, meta.startHere, JSON.stringify(meta.contents), frames.length, meta.title, meta.brand, meta.campaign, meta.category, keepManual, JSON.stringify(meta.tags)]);
      // a sharper cover from the first frame, when Blob storage is set up
      try {
        const first = frames[0];
        const urls = await renderUrls(token, key, [first.id], 0.5);
        const cover = urls[first.id] ? await cacheImage(urls[first.id]!, `covers/${key}-frame.png`) : null;
        if (cover) await q(`update files set cover_url = $2 where key = $1`, [key, cover]);
      } catch { /* cover is optional */ }
      await q(`update jobs set status = 'done', phase = 'done' where id = $1`, [job.id]);
      return false;
    }
    await q(`update jobs set lease_until = null where id = $1`, [job.id]); // let the next tick continue right away
    return true;
  } catch (e: any) {
    if (e instanceof FigmaRateLimit) {
      await q(`update jobs set lease_until = now() + ($2 || ' seconds')::interval where id = $1`, [job.id, String(Math.min(e.retryAfter, 120))]);
      await setStep(key, "Waiting for Figma (rate limit)…");
      return true;
    }
    const msg = e instanceof FigmaAuthError ? e.message : String(e?.message || e).slice(0, 300);
    await q(`update jobs set status = 'error', error = $2 where id = $1`, [job.id, msg]);
    await q(`update files set status = 'error', step = '', error = $2, updated_at = now() where key = $1`, [key, msg]);
    return false;
  }
}

async function insertFrames(key: string, pageId: string, frames: RawFrame[], descs: Map<string, { desc: string; keywords: string[] }>) {
  const rows = frames.map((f, i) => {
    const d = descs.get(f.id) || { desc: "", keywords: [] };
    return [key, pageId, f.id, f.name.slice(0, 160), f.type, f.section.slice(0, 100), f.w, f.h, formatOf(f.w, f.h), isComponentLike(f.type, f.name),
      JSON.stringify(f.texts), f.texts.join(" · ").slice(0, 2000), d.desc, JSON.stringify(d.keywords), i];
  });
  for (let i = 0; i < rows.length; i += 40) {
    const chunk = rows.slice(i, i + 40);
    const values = chunk.map((_, r) => `(${Array.from({ length: 15 }, (_, c) => `$${r * 15 + c + 1}`).join(",")})`).join(",");
    await q(`insert into frames(file_key, page_id, frame_id, name, type, section, w, h, format, is_component, texts, text_blob, descr, keywords, ord)
             values ${values} on conflict (file_key, frame_id) do update set page_id = excluded.page_id, name = excluded.name, type = excluded.type,
             section = excluded.section, w = excluded.w, h = excluded.h, format = excluded.format, is_component = excluded.is_component,
             texts = excluded.texts, text_blob = excluded.text_blob, descr = excluded.descr, keywords = excluded.keywords, ord = excluded.ord`, chunk.flat());
  }
}

/** Queue (or re-queue) a file for indexing by this user. */
export async function enqueue(key: string, userId: string) {
  await q(`update jobs set status = 'cancelled' where file_key = $1 and status in ('queued','running')`, [key]);
  await q(`insert into jobs(file_key, user_id) values ($1, $2)`, [key, userId]);
}
