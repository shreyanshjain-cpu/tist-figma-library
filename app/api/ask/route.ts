import { NextRequest } from "next/server";
import { streamText, tool, stepCountIs } from "ai";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { q } from "@/lib/db";
import { searchLibrary } from "@/lib/search";
import { MODEL_SMART } from "@/lib/ai";
import { nodeLink } from "@/lib/format";
import { unauthorized } from "@/lib/http";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!(await requireUser())) return unauthorized();
  const { messages } = await req.json().catch(() => ({ messages: [] }));
  const files = await q<any>(`select key, kind, title, name, brand, category, left(summary, 260) as summary from files where status = 'ready' order by updated_at desc limit 200`);
  const lib = files.map(f => ({ key: f.key, title: f.title || f.name, brand: f.brand, category: f.category, summary: f.summary, url: nodeLink(f.kind, f.key) }));
  const result = streamText({
    model: MODEL_SMART,
    system: `You are the TIST Figma Library guide. TIST is a content-first influencer marketing agency. Help team members, especially new joiners, find the right Figma file, page or frame.
Library (${lib.length} files): ${JSON.stringify(lib).slice(0, 18000)}
Use search_library and get_file before answering. Answer briefly and concretely. Link everything you point to as markdown links [label](url) using the exact urls from the tools. If nothing fits, say so and suggest search words. Plain text only besides links and **bold**.`,
    messages: (Array.isArray(messages) ? messages : []).slice(-12).map((m: any) => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) })),
    stopWhen: stepCountIs(6),
    tools: {
      search_library: tool({
        description: "Keyword search across every indexed Figma file, page and frame (names, descriptions, keywords and text inside frames). Use short keyword queries; call again with different words if needed.",
        inputSchema: z.object({ query: z.string() }),
        execute: async ({ query }) => {
          const r = await searchLibrary({ q: query, limit: 12 });
          return {
            files: r.files.slice(0, 6).map(f => ({ title: f.title, brand: f.brand, category: f.category, summary: String(f.summary || "").slice(0, 200), url: f.url })),
            pages: r.pages.slice(0, 8).map(p => ({ file: p.fileTitle, page: p.name, purpose: p.purpose, summary: String(p.summary || "").slice(0, 200), url: p.url })),
            frames: r.frames.slice(0, 12).map(f => ({ file: f.fileTitle, page: f.pageName, frame: f.name, format: f.format, desc: f.desc, url: f.url })),
          };
        },
      }),
      get_file: tool({
        description: "Get one file's library card and page summaries by key.",
        inputSchema: z.object({ key: z.string() }),
        execute: async ({ key }) => {
          const [f] = await q<any>(`select * from files where key = $1`, [key]);
          if (!f) return { error: "No file with that key" };
          const pages = await q<any>(`select page_id, name, purpose, left(summary, 220) as summary, frame_count from pages where file_key = $1 order by ord`, [key]);
          return { title: f.title || f.name, brand: f.brand, campaign: f.campaign, category: f.category, summary: f.summary, startHere: f.start_here, notes: String(f.notes || "").slice(0, 600),
            url: nodeLink(f.kind, f.key), pages: pages.map(p => ({ name: p.name, purpose: p.purpose, summary: p.summary, frames: p.frame_count, url: nodeLink(f.kind, f.key, p.page_id) })) };
        },
      }),
    },
  });
  return result.toTextStreamResponse();
}
