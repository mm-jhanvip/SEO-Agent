# Backend source

This folder contains the Express entry point and the modules that define the API's data contracts, prompts, authentication, and SEO workflow.

## Files and modules

- `server.ts` configures Express security headers, session middleware, JSON handling, rate-limited uploads, API endpoints, error responses, and production static hosting.
- `auth.ts` implements Google OAuth sign-in, session handling, and server-side authorization for page generation.
- `types.ts` defines the parsed document, research, analysis, SEO, and enhancement data structures shared by the services and routes.
- `prompts.ts` holds the language-model analysis and enhancement instructions.
- `services/` implements parsing and factual SEO checks, model-based scoring, optional research, content assembly, page-brief generation, and call limits. See [service guide](services/README.md).

## How modules work together

The server validates the upload and passes it to `services/pipeline.ts`. Services exchange the types from `types.ts`; prompts and model schemas shape the bounded model requests, and the pipeline returns the combined analysis and export content. The server applies authentication to protected page generation and uses the assembler for DOCX exports.

TypeScript uses NodeNext module resolution; local TypeScript imports use `.js` extensions so the compiled files run directly in Node. Build with `npm run build:api` from the repository root.
