# Frontend

The frontend is the React application built and served by Vite. Its workspace manifest declares React, React DOM, Vite, the React plugin, and the frontend TypeScript toolchain.

## Contents

- `index.html` is the browser document shell.
- `vite.config.ts` enables the React plugin and proxies `/api` requests to Express at `http://localhost:3001` during development.
- `tsconfig.json` enables strict browser TypeScript checking.
- `src/` contains the mounted React UI, its state and API interactions, and styles. See [source guide](src/README.md).

Use the root commands `npm run dev:web`, `npm run build:web`, or `npm run typecheck`. The API and frontend can be run together with `npm run dev` from the repository root. In production, Vite output goes to `dist/` and the Express server serves it.
