# Data

This folder holds small, repository-managed data inputs used by the API.

- `sitemap_urls.txt` lists approved public URLs, one per line, for internal-link suggestions. Blank lines and lines beginning with `#` are ignored.

`backend/src/services/pipeline.ts` reads this file from the repository root and passes valid HTTP(S) URLs to `services/research.ts`. The file is optional at runtime; if unavailable, analysis continues without sitemap suggestions. Add only URLs approved for use in recommendations.
