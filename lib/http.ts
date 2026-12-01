import { NextResponse, after } from "next/server";
import { workerSecret } from "./crypto";
import { appUrl } from "./figma";

export const json = (data: any, status = 200) => NextResponse.json(data, { status });
export const unauthorized = () => json({ error: "Sign in with your TIST Google account." }, 401);

/** Starts the indexer in a fresh function invocation (returns as soon as it has been accepted). */
export async function callTick(fileKey?: string) {
  try {
    await fetch(appUrl() + "/api/index/tick" + (fileKey ? `?file=${encodeURIComponent(fileKey)}` : ""), {
      method: "POST", headers: { "x-worker-secret": workerSecret() }, signal: AbortSignal.timeout(15000),
    });
  } catch (e) { console.error("callTick", e); }
}
/** Kick the background indexer after the current response is sent. */
export function kickWorker(fileKey?: string) { after(() => callTick(fileKey)); }
