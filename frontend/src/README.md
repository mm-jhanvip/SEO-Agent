# Frontend source

This folder contains the React application entry point, main screen, and UI styles.

- `main.tsx` mounts the React application into the root element from `../index.html`.
- `App.tsx` manages authentication status, document upload, the upload-side SEO preparation guide, analysis requests, the tabbed results view, and Markdown/DOCX downloads. It calls the Express API using same-origin `/api` routes.
- `seoScores.ts` maps the backend's model-generated category scores and rationales to the labels shown in the score breakdown; it does not recalculate or substitute scores in the browser.
- `seoScores.test.ts` checks model score mapping, rationales, and that unavailable model scores are not replaced with static values.
- `styles.css` defines the responsive layout and component styling used by the application.

The API response is rendered as structured analysis and recommendations; the frontend does not contain model credentials or enforce the page-generation authorization boundary. The Express API makes that access decision.
