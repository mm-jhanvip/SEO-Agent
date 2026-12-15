import "dotenv/config";
import { existsSync } from "node:fs";
import { join } from "node:path";
import express from "express";
import helmet from "helmet";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { authCookieMiddleware, createAuthRouter, isAuthorizedRequest } from "./auth.js";
import { buildOptimizedDocx } from "./services/assembler.js";
import { DocumentParseError } from "./services/parser.js";
import { analyzeCaseStudy } from "./services/pipeline.js";

const port = Number(process.env.PORT) || 3000;
const app = express();
const production = process.env.NODE_ENV === "production";

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginResourcePolicy: false,
  frameguard: false,
}));
app.use(authCookieMiddleware());
app.use(express.json({ limit: "3mb" }));

app.get("/api/health", (_request, response) => response.json({ status: "ok" }));
app.use("/api/auth", createAuthRouter());

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 1 },
});
const analyzeLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

app.post("/api/analyze", analyzeLimit, upload.single("file"), async (request, response) => {
  const generateCaseStudyPage = request.body?.generateCaseStudyPage === "true";
  if (generateCaseStudyPage && !isAuthorizedRequest(request)) {
    response.status(403).json({ error: "Your Google account is not authorized to generate case study pages." });
    return;
  }
  if (!request.file) {
    response.status(400).json({ error: "Upload one supported case-study document.", stage: "file-validation" });
    return;
  }
  try {
    const result = await analyzeCaseStudy(request.file.originalname, request.file.buffer, { generateCaseStudyPage });
    response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown analysis error.";
    if (error instanceof DocumentParseError) {
      console.error(`Case-study ${error.stage} failed:`, message);
      response.status(error.statusCode).json({ error: message, stage: error.stage });
      return;
    }
    console.error("Case-study analysis failed:", message);
    response.status(500).json({
      error: "Analysis failed after document extraction. Check the server logs and model configuration.",
      stage: "analysis",
    });
  }
});

app.post("/api/export/docx", async (request, response) => {
  const optimized = request.body?.optimized_case_study;
  const enhancement = request.body?.enhancement;
  if (!optimized || typeof optimized !== "object"
    || !enhancement || typeof enhancement !== "object"
    || typeof (optimized as Record<string, unknown>).clean_body_markdown !== "string"
    || typeof (enhancement as Record<string, unknown>).meta_title !== "string"
    || typeof (enhancement as Record<string, unknown>).meta_description !== "string"
    || typeof (enhancement as Record<string, unknown>).slug !== "string") {
    response.status(400).json({ error: "The optimized case-study content is incomplete." });
    return;
  }
  try {
    const buffer = await buildOptimizedDocx(
      optimized as { clean_body_markdown: string },
      enhancement as { meta_title: string; meta_description: string; slug: string },
    );
    response.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    response.setHeader("Content-Disposition", 'attachment; filename="optimized-case-study.docx"');
    response.send(buffer);
  } catch (error) {
    console.error("DOCX export failed:", error instanceof Error ? error.message : "unknown error");
    response.status(500).json({ error: "DOCX export failed. Check the server logs and try again." });
  }
});

app.use("/api", (_request, response) => response.status(404).json({ error: "API endpoint not found." }));

const frontendDirectory = join(process.cwd(), "frontend", "dist");
if (existsSync(frontendDirectory)) {
  app.use(express.static(frontendDirectory, { index: false, maxAge: production ? "1h" : 0 }));
  app.use((request, response, next) => {
    if ((request.method !== "GET" && request.method !== "HEAD") || request.path.startsWith("/api/")) {
      next();
      return;
    }
    response.sendFile(join(frontendDirectory, "index.html"), (error) => {
      if (error) next(error);
    });
  });
}

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  if (error instanceof multer.MulterError) {
    response.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400)
      .json({
        error: error.code === "LIMIT_FILE_SIZE" ? "The upload exceeds the 20 MB limit." : "Upload one file at a time.",
        stage: "upload",
      });
    return;
  }
  console.error("Unhandled request error:", error instanceof Error ? error.message : "unknown error");
  response.status(500).json({ error: "The request could not be completed. Check the server logs.", stage: "request" });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`SEO Agent server listening on http://0.0.0.0:${port} (${production ? "production" : "development"}).`);
});
