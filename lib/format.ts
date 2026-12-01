export function formatOf(w?: number | null, h?: number | null) {
  if (!w || !h) return "";
  const r = w / h, near = (a: number) => Math.abs(r - a) / a < 0.035;
  if (near(9 / 16)) return "9:16 Vertical";
  if (near(4 / 5)) return "4:5 Portrait";
  if (near(1)) return "1:1 Square";
  if (near(16 / 9)) return "16:9 Landscape";
  if (near(4 / 3)) return "4:3 Deck";
  if (w >= 1200 && r > 1.2 && r < 1.85) return "Desktop screen";
  if (near(210 / 297) || near(297 / 210)) return "A4 / Print";
  if (w <= 440 && h >= 640) return "Mobile screen";
  if (w >= 1200 && h > w * 1.3) return "Web page";
  return r > 1 ? "Landscape" : "Portrait";
}
export const FORMATS = ["9:16 Vertical", "4:5 Portrait", "1:1 Square", "16:9 Landscape", "4:3 Deck", "Desktop screen", "A4 / Print", "Mobile screen", "Web page"];
export const CATEGORIES = ["Pitch Deck", "Campaign Creatives", "Storyboard / Script", "Moodboard", "Brand Guidelines", "Social Templates", "Website / UI", "Presentation", "Other"];
export function isComponentLike(type?: string | null, name?: string | null) {
  return /COMPONENT|INSTANCE/.test(type || "") || /\b(button|btn|cta|chip|toggle|card|badge|tag|input|field|icon|nav|tab)\b/i.test(name || "");
}
export function parseFigmaUrl(raw: string) {
  const u = String(raw || "").trim();
  const m = u.match(/figma\.com\/(design|file|proto|board|slides)\/([0-9a-zA-Z]{15,128})(?:\/branch\/([0-9a-zA-Z]{15,128}))?(?:\/([^?#\s]*))?/);
  if (!m) return null;
  const kind = m[1] === "board" ? "board" : m[1] === "slides" ? "slides" : "design";
  const key = m[3] || m[2];
  let name = "";
  try { name = decodeURIComponent((m[4] || "").split("/")[0] || "").replace(/[-_]+/g, " ").trim(); } catch { name = ""; }
  return { key, kind, name, url: `https://www.figma.com/${kind}/${key}/` };
}
export function nodeLink(kind: string | null | undefined, key: string, nodeId?: string) {
  const base = `https://www.figma.com/${kind || "design"}/${key}/`;
  return nodeId ? base + "?node-id=" + encodeURIComponent(nodeId.replace(/:/g, "-")) : base;
}
