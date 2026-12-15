# Dev Container

`devcontainer.json` configures a Node.js development container for the React/Express application.

The container uses a Node 22 image, runs `npm install` after creation, and forwards port `5173` for Vite and `3001` for the Express API. Open the repository root and run `npm run dev` to start both workspaces. Copy `.env.example` to `.env` and configure the required session secret and optional model/OAuth settings before starting the API.
