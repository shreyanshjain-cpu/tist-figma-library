import { generateObject } from "ai";
import { z } from "zod";
import { CATEGORIES, formatOf } from "./format";
import type { RawFrame } from "./figma";

export const MODEL_FAST = process.env.MODEL_FAST || "anthropic/claude-haiku-5.5";
export const MODEL_SMART = process.env.MODEL_SMART || "anthropic/claude-sonnet-5.5";

const PageOut = z.object({
  summary: z.string().describe("2 sentences: what this page contains and what it is for, concrete (brand, campaign, deliverable)"),
  purpose: z.string().describe("2-3 word label e.g. Pitch deck, Reel storyboard, Moodboard, Final creatives, Creator scripts, Brand assets, UI screens, Archive, Working / WIP"),
  frames: z.array(z.object({
    id: z.string(),
    desc: z.string().describe("one plain sentence on what this frame shows, using its text"),
    keywords: z.array(z.string()).describe("3-6 short search keywords: brand, product, theme, format, creator names, hooks"),
  })),
});

export async function summarisePage(fileName: string, hint: string, pageName: string, frames: RawFrame[], notes: string[]) {
  const descs = new Map<string, { desc: string; keywords: string[] }>();
  let summary = "", purpose = "";
  for (let i = 0; i < frames.length; i += 45) {
    const chunk = frames.slice(i, i + 45).map(f => ({ id: f.id, name: f.name.slice(0, 80), format: formatOf(f.w, f.h), size: f.w ? `${f.w}x${f.h}` : "", section: f.section.slice(0, 60), text: f.texts.join(" | ").slice(0, 420) }));
    const { object } = await generateObject({
      model: MODEL_FAST,
      schema: PageOut,
      prompt: `You are indexing a Figma file for TIST, a content-first influencer marketing agency, so new team members can find things fast.
File: "${fileName.slice(0, 140)}"${hint ? `\nTeam context: ${hint.slice(0, 300)}` : ""}
Page: "${pageName.slice(0, 140)}"${notes.length ? `\nLoose text on the page: ${notes.slice(0, 12).join(" | ").slice(0, 600)}` : ""}
Frames as JSON (name, format from dimensions, text found inside):
${JSON.stringify(chunk)}
Describe every frame id given. Do not invent facts that are not suggested by names or text.`,
    });
    for (const f of object.frames) descs.set(f.id, { desc: f.desc.slice(0, 240), keywords: f.keywords.map(k => k.slice(0, 40)).slice(0, 6) });
    if (!summary) { summary = object.summary.slice(0, 500); purpose = object.purpose.slice(0, 40); }
  }
  return { summary, purpose, descs };
}

const FileOut = z.object({
  title: z.string(), brand: z.string(), campaign: z.string(),
  category: z.enum(CATEGORIES as [string, ...string[]]),
  summary: z.string(), startHere: z.string(),
  contents: z.array(z.string()), tags: z.array(z.string()),
});

export async function summariseFile(fileName: string, hint: string, pages: { name: string; purpose: string; summary: string; frames: RawFrame[] }[]) {
  const brief = pages.map(p => ({ page: p.name, purpose: p.purpose, summary: p.summary, frames: p.frames.length, formats: [...new Set(p.frames.map(f => formatOf(f.w, f.h)).filter(Boolean))].slice(0, 4), sampleFrames: p.frames.slice(0, 8).map(f => f.name) }));
  const { object } = await generateObject({
    model: MODEL_SMART,
    schema: FileOut,
    prompt: `You are writing the library card for a Figma file at TIST, a content-first influencer marketing agency. A new joiner should understand in 20 seconds what this file is, which brand it is for, and where to start.
File name: "${fileName.slice(0, 160)}"${hint ? `\nTeam context: ${hint.slice(0, 300)}` : ""}
Pages: ${JSON.stringify(brief).slice(0, 24000)}
Fields: title = clean human title; brand = brand or client, empty if unclear; campaign = campaign/project or empty; summary = 3 sentences (what it is, who/what for, stage: pitch, production, final, archive); startHere = 1-2 sentences naming the page to open first and why; contents = 4-7 short page-aware bullets; tags = 6-12 search keywords. Leave a field empty rather than guessing.`,
  });
  return {
    title: object.title.slice(0, 140) || fileName, brand: object.brand.slice(0, 80), campaign: object.campaign.slice(0, 120),
    category: object.category, summary: object.summary.slice(0, 900), startHere: object.startHere.slice(0, 400),
    contents: object.contents.map(s => s.slice(0, 160)).slice(0, 8), tags: object.tags.map(s => s.slice(0, 40)).slice(0, 14),
  };
}
