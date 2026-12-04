import { neon } from "@neondatabase/serverless";

let _sql: ReturnType<typeof neon> | null = null;
export function sql() {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Add a Neon Postgres database to the Vercel project.");
    _sql = neon(url);
  }
  return _sql;
}
/** Parameterised query: q("select * from files where key = $1", [key]) */
export async function q<T = any>(text: string, params: any[] = []): Promise<T[]> {
  await ensureSchema();
  return (await sql().query(text, params)) as T[];
}

const SCHEMA = [
  `create table if not exists users(
     id text primary key, email text unique not null, name text, image text,
     figma_user_id text, figma_handle text, figma_email text,
     figma_access text, figma_refresh text, figma_expires_at timestamptz,
     created_at timestamptz default now())`,
  `create table if not exists files(
     key text primary key, url text, kind text default 'design', name text, title text, brand text, campaign text,
     category text, summary text, start_here text, contents jsonb default '[]', tags jsonb default '[]',
     notes text default '', notes_at timestamptz, status text default 'queued', step text, error text,
     page_count int default 0, frame_count int default 0, cover_url text, hint text,
     added_by text, indexed_with text, added_at timestamptz default now(), updated_at timestamptz default now(),
     edited_at timestamptz, figma_last_modified text)`,
  `create table if not exists pages(
     file_key text references files(key) on delete cascade, page_id text, name text, ord int,
     summary text, purpose text, notes jsonb default '[]', frame_count int default 0,
     primary key(file_key, page_id))`,
  `create table if not exists frames(
     file_key text references files(key) on delete cascade, page_id text, frame_id text, name text, type text,
     section text, w int, h int, format text, is_component boolean default false,
     texts jsonb default '[]', text_blob text default '', descr text default '', keywords jsonb default '[]', ord int,
     primary key(file_key, frame_id))`,
  `create index if not exists frames_file_idx on frames(file_key)`,
  `create table if not exists jobs(
     id bigserial primary key, file_key text, user_id text, phase text default 'list', cursor int default 0,
     pages jsonb default '[]', status text default 'queued', lease_until timestamptz, attempts int default 0,
     error text, created_at timestamptz default now(), updated_at timestamptz default now())`,
  `create index if not exists jobs_status_idx on jobs(status)`,
  `create table if not exists thumbs(file_key text references files(key) on delete cascade, frame_id text, url text,
     primary key(file_key, frame_id))`,
  `alter table users add column if not exists last_seen_at timestamptz`,
];
let schemaReady: Promise<void> | null = null;
export function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => { for (const s of SCHEMA) await sql().query(s); })().catch(e => { schemaReady = null; throw e; });
  }
  return schemaReady;
}
