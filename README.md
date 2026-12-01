# TIST Figma Library

Every TIST Figma file, mapped and searchable. Team members sign in with their TIST Google account,
connect their Figma once, and paste Figma links. Each file is read page by page through Figma's REST API
(view access is enough), summarised by Claude, and saved to one shared library that everyone at TIST can search.

## How it works

| Piece | What it does |
|---|---|
| **Sign-in** | Google sign-in, limited to `@tistmedia.in` (Auth.js) |
| **Connect Figma** | Each person approves the private "TIST Figma Library" Figma app once; tokens are stored encrypted |
| **Indexer** | `POST /api/files` queues a job; `/api/index/tick` reads one page at a time and hands off to the next step, so long files never hit Vercel's time limit |
| **Summaries & Ask** | Claude via Vercel AI Gateway: Haiku 5.5 for frames and pages, Sonnet 5.5 for file cards and Ask |
| **Search** | Postgres (Neon) + server-side scoring; frames must match on their own content; live suggestions under the hero search |
| **Images** | File covers and frame previews rendered by Figma and stored in Vercel Blob |

## Environment variables

See `.env.example`. On Vercel:

- `AUTH_SECRET`: run `npx auth secret`, paste the value (also encrypts Figma tokens)
- `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`: Google Cloud OAuth client (Web application).
  Authorised redirect URI: `https://<your-domain>/api/auth/callback/google`
- `ALLOWED_EMAIL_DOMAIN`: `tistmedia.in`
- `FIGMA_CLIENT_ID`, `FIGMA_CLIENT_SECRET`: from figma.com/developers/apps.
  Redirect URL: `https://<your-domain>/api/auth/figma/callback`
- `APP_URL`: optional on Vercel (defaults to the project's production domain); set it if you add a custom domain
- `DATABASE_URL`: added automatically when you connect a Neon database (Storage tab)
- `BLOB_READ_WRITE_TOKEN`: added automatically when you create a Blob store (Storage tab)
- AI Gateway authenticates automatically on Vercel. For local dev, set `AI_GATEWAY_API_KEY`.

The database tables are created automatically on the first request.

## Local development

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev                  # http://localhost:3000
```

## Limits to know

- Files are read with the Figma access of the person who adds them. If they disconnect or leave,
  the saved data stays, but re-indexing needs someone else with access to click Re-index.
- The Figma app is private to the TIST Media team, so only members of that Figma team can connect.
- Up to 150 top-level frames per page are indexed.
