import { randomBytes, timingSafeEqual } from "node:crypto";
import cookieSession from "cookie-session";
import { OAuth2Client } from "google-auth-library";
import { Router, type Request } from "express";
import { isAuthorizedCaseStudyUser } from "./services/caseStudyPage.js";

type AuthUser = {
  email: string;
  emailVerified: boolean;
  name: string;
};

function googleClient(): OAuth2Client | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const configuredBase = process.env.APP_BASE_URL?.trim();
  const publicBase = process.env.APP_URL?.trim();
  const baseUrl = configuredBase && !/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?/i.test(configuredBase)
    ? configuredBase
    : (publicBase || configuredBase);
  if (!baseUrl) return null;
  return new OAuth2Client(
    clientId,
    clientSecret,
    new URL("/api/auth/callback", baseUrl).toString(),
  );
}

export function authCookieMiddleware() {
  const configuredSecret = process.env.SESSION_SECRET?.trim();
  const secret = configuredSecret && configuredSecret.length >= 16
    ? configuredSecret
    : randomBytes(32).toString("hex");
  if (!configuredSecret) {
    console.warn("SESSION_SECRET is not set; using an ephemeral session secret for this process.");
  }
  return cookieSession({
    name: "seo-agent-session",
    keys: [secret],
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function sameState(expected: string | undefined, received: string | undefined): boolean {
  if (!expected || !received) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(received);
  return left.length === right.length && timingSafeEqual(left, right);
}

function userFromRequest(request: Request): AuthUser | null {
  const user = request.session?.user as AuthUser | undefined;
  if (!user || typeof user.email !== "string" || typeof user.emailVerified !== "boolean") return null;
  return user;
}

export function isAuthorizedRequest(request: Request): boolean {
  const user = userFromRequest(request);
  return Boolean(user && isAuthorizedCaseStudyUser(user.email, user.emailVerified));
}

export function createAuthRouter(): Router {
  const router = Router();

  router.get("/me", (request, response) => {
    const user = userFromRequest(request);
    response.json({
      authenticated: Boolean(user),
      authorized: Boolean(user && isAuthorizedCaseStudyUser(user.email, user.emailVerified)),
      email: user?.email ?? null,
    });
  });

  router.get("/login", (request, response) => {
    const client = googleClient();
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!client || !clientId) {
      response.status(503).json({ error: "Google sign-in is not configured on this server." });
      return;
    }
    const state = randomBytes(32).toString("hex");
    request.session = { oauthState: state };
    const url = client.generateAuthUrl({
      access_type: "online",
      prompt: "select_account",
      scope: ["openid", "email", "profile"],
      state,
    });
    response.redirect(url);
  });

  router.get("/callback", async (request, response) => {
    const client = googleClient();
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const code = typeof request.query.code === "string" ? request.query.code : "";
    const returnedState = typeof request.query.state === "string" ? request.query.state : "";
    const expectedState = request.session?.oauthState as string | undefined;
    request.session = null;
    if (!client || !clientId || !code || !sameState(expectedState, returnedState)) {
      response.redirect("/?auth=failed");
      return;
    }
    try {
      const { tokens } = await client.getToken(code);
      if (!tokens.id_token) throw new Error("Google did not return an ID token.");
      const ticket = await client.verifyIdToken({ idToken: tokens.id_token, audience: clientId });
      const payload = ticket.getPayload();
      if (!payload?.email || payload.email_verified !== true) {
        response.redirect("/?auth=unverified");
        return;
      }
      request.session = {
        user: {
          email: payload.email,
          emailVerified: true,
          name: payload.name ?? "",
        } satisfies AuthUser,
      };
      response.redirect("/");
    } catch (error) {
      console.error("Google sign-in callback failed:", error instanceof Error ? error.message : "unknown error");
      response.redirect("/?auth=failed");
    }
  });

  router.post("/logout", (request, response) => {
    request.session = null;
    response.json({ ok: true });
  });

  return router;
}
