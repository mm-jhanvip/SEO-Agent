# Backend

The backend is the Express and TypeScript API workspace. It accepts document uploads, coordinates analysis, serves authentication and export endpoints, and serves the built frontend in production.

## Contents

- `package.json` defines the API workspace scripts; root dependencies are declared in the root package manifest.
- `tsconfig.json` compiles strict NodeNext TypeScript from `src/` into `dist/`.
- `src/` contains the API, domain types, authentication, prompts, and processing services. See [source guide](src/README.md).
- `templates/` contains the case-study page brief template used by the API. See [template guide](templates/README.md).
- `test/` contains Vitest tests for API processing behavior. See [test guide](test/README.md).

## Request flow

`src/server.ts` validates and routes requests. `/api/analyze` calls the pipeline, which parses the document, runs deterministic checks and optional research, calls the configured language model when available, and assembles the response. `/api/auth` handles optional Google sign-in and the page-generation allowlist. `/api/export/docx` creates a DOCX from the optimized result. In production, Express serves `frontend/dist`.

The API reads environment settings from the repository-root `.env` through `dotenv/config`. The session secret is required at startup; production requires at least 32 characters. See the [root setup guide](../README.md) and `.env.example` for configuration.
