# Backend tests

`pipeline.test.ts` contains Vitest tests for the API's processing workflow, including bounded inputs and model calls, source-fact preservation, and page-generation authorization.

Run the suite from the repository root with:

```powershell
npm test
```

Tests use the shared TypeScript/Vitest toolchain declared in the root package manifest. Add focused regression cases here when changing the pipeline or its service contracts.
