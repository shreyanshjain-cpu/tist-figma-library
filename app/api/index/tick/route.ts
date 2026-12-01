import { NextRequest, after } from "next/server";
import { requireUser } from "@/lib/auth";
import { workerSecret } from "@/lib/crypto";
import { tick } from "@/lib/indexer";
import { json, unauthorized, callTick } from "@/lib/http";

export const maxDuration = 300;

// Called by the app itself (chained step after step) and by open browser tabs while a file is indexing.
// Responds immediately; the work runs after the response, and hands off to a new invocation when more remains.
export async function POST(req: NextRequest) {
  const internal = req.headers.get("x-worker-secret") === workerSecret();
  if (!internal && !(await requireUser())) return unauthorized();
  const file = req.nextUrl.searchParams.get("file") || undefined;
  after(async () => {
    const more = await tick(file);
    if (more) await callTick(file);
  });
  return json({ accepted: true });
}
