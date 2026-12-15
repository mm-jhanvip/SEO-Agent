# SEO Agent

SEO Agent reviews case-study documents and produces SEO recommendations, a source-grounded rewrite, and optional page-generation guidance. It consists of a React/Vite frontend and an Express/TypeScript API.

## Requirements and installation

- Node.js 20 or newer
- npm

From the project root in PowerShell:

```powershell
Copy-Item .env.example .env
npm install
```

Set a private `SESSION_SECRET` in `.env` before starting the API. Set `GEMINI_API_KEY` (or `GOOGLE_API_KEY`) to enable Gemini analysis. Never commit `.env` or put server secrets in frontend code.

## Run and test

```powershell
npm run dev
npm test
npm run typecheck
npm run build
```

Vite normally serves the frontend at `http://localhost:5173` and proxies `/api` requests to Express on port `3001`. `PORT` can change the API port; keep the Vite proxy aligned if you change it. For Ollama, set `LLM_PROVIDER=ollama`, configure `OLLAMA_MODEL`, and run Ollama separately. External search research is optional.

For production, build first with `npm run build`, set `NODE_ENV=production`, use a `SESSION_SECRET` with at least 32 characters, set the public `APP_BASE_URL`, and run `npm start` behind a TLS reverse proxy.

## Environment and optional Google sign-in

`.env.example` documents the server configuration: `PORT`, `NODE_ENV`, `APP_BASE_URL`, `SESSION_SECRET`, `LLM_PROVIDER`, `GEMINI_API_KEY`/`GOOGLE_API_KEY`, `GEMINI_MODEL`, `OLLAMA_MODEL`, and `RESEARCH_TIMEOUT_MS`. Keep credentials private. Google sign-in is optional; when enabled, configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `CASE_STUDY_PAGE_EMAIL`. Register `${APP_BASE_URL}/api/auth/callback` as the OAuth redirect URI. The API enforces the verified-account allowlist for static page generation.

## Folder guide

- [Backend overview](backend/README.md) and [backend source](backend/src/README.md)
- [Backend services](backend/src/services/README.md), [tests](backend/test/README.md), and [page brief template](backend/templates/README.md)
- [Frontend overview](frontend/README.md) and [frontend source](frontend/src/README.md)
- [Research URL data](data/README.md)
- [Dev Container setup](.devcontainer/README.md)

The root `package.json` defines the npm workspaces and shared scripts. `package-lock.json` pins the installed dependency tree. Each application workspace has its own package and TypeScript configuration.
