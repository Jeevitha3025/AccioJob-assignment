import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type NextFunction, type Request, type Response } from "express";
import { z, ZodError } from "zod";
import { createGenie } from "./agent/genie.ts";
import { LANGUAGES } from "./agent/language.ts";
import { credentialsSchema, profileSchema } from "./auth.ts";
import { config } from "./config.ts";
import { buildMcpServer } from "./mcp.ts";
import type { Services } from "./services.ts";
import { ALLERGENS, AppError, DIETS, type User } from "./types.ts";

function rateLimit(max: number, windowMs = 60_000) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = req.ip ?? "";
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.reset < now) hits.set(key, (entry = { n: 0, reset: now + windowMs }));
    next(++entry.n > max ? new AppError("rate_limited", "Too many requests, try again in a minute", 429) : undefined);
  };
}

const bearer = (req: Request) => req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];

function sse(res: Response) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" });
  res.flushHeaders();
  const ping = setInterval(() => res.write(": ping\n\n"), 20_000);
  res.on("close", () => clearInterval(ping));
  return (event: { type: string }) => res.write(`data: ${JSON.stringify(event)}\n\n`);
}

export function createApp(services: Services) {
  const { auth, catalog, orders, groups } = services;
  const genie = createGenie(services);
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "100kb" }));

  const requireUser = async (req: Request, res: Response, next: NextFunction) => {
    const user = await auth.userForToken(bearer(req));
    if (!user) return next(new AppError("unauthorized", "Sign in again: missing or invalid token", 401));
    res.locals.user = user;
    next();
  };
  const me = (res: Response) => res.locals.user as User;

  app.get("/healthz", (_req, res) => void res.json({ ok: true, agent: genie.mode }));

  // MCP over Streamable HTTP, stateless: a fresh server per request, scoped to the token's user.
  app.post("/mcp", requireUser, async (req, res) => {
    const server = buildMcpServer(services, me(res));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all("/mcp", (_req, res) => void res.status(405).set("allow", "POST").json({ error: "Method not allowed" }));

  const api = express.Router();
  api.post("/eval/token", rateLimit(120), async (req, res) => {
    const p = profileSchema.partial().parse(req.body ?? {});
    res.json({ token: (await auth.evalUser(p)).token });
  });
  api.post("/auth/signup", rateLimit(20), async (req, res) => {
    const c = credentialsSchema.parse(req.body);
    const p = profileSchema.partial().parse(req.body);
    res.json(await auth.signup(c.email, c.password, p));
  });
  api.post("/auth/login", rateLimit(20), async (req, res) => {
    const c = credentialsSchema.parse(req.body);
    res.json(await auth.login(c.email, c.password));
  });

  // Group links: the unguessable id is the permission to look and to add dishes.
  const member = z.object({
    key: z.string().min(16).max(64), name: z.string().trim().min(1).max(30),
    diet: z.enum(DIETS), allergens: z.array(z.enum(ALLERGENS)),
  });
  api.post("/groups/:id/view", rateLimit(120), async (req, res) => {
    const who = member.optional().parse(req.body?.member);
    res.json(await groups.view(String(req.params.id), await auth.userForToken(bearer(req)), who ?? null));
  });
  api.post("/groups/:id/items", rateLimit(60), async (req, res) => {
    const b = z.object({ member, dishId: z.string(), qty: z.number().int().min(0).max(20) }).parse(req.body);
    await groups.setItem(String(req.params.id), b.member, b.dishId, b.qty);
    res.json({ ok: true });
  });

  api.use(requireUser);
  api.post("/groups", async (req, res) => void res.json(await groups.create(me(res), z.object({ restaurantId: z.string() }).parse(req.body).restaurantId)));
  api.post("/groups/:id/preview", async (req, res) => void res.json(await groups.preview(me(res), req.params.id)));
  api.post("/groups/:id/order", async (req, res) => {
    const b = z.object({ confirmationId: z.string(), confirmHighValue: z.boolean().default(false) }).parse(req.body);
    res.json(await groups.place(me(res), req.params.id, b.confirmationId, b.confirmHighValue));
  });
  api.get("/profile", (_req, res) => void res.json(me(res)));
  api.put("/profile", async (req, res) => void res.json(await auth.updateProfile(me(res), profileSchema.partial().parse(req.body))));

  const flag = z.enum(["true", "false"]).transform((v) => v === "true").optional();
  const num = z.coerce.number().positive().optional();
  api.get("/restaurants", (req, res) => {
    const f = z.object({ q: z.string().max(80).optional(), cuisine: z.string().optional(), veg: flag, openNow: flag, discount: z.enum(["any", "20%", "10%", "Flat"]).optional(), maxPrice: num, minRating: num, maxEta: num }).parse(req.query);
    res.json(catalog.search(me(res), {
      query: f.q, cuisine: f.cuisine, veg: f.veg, max_price: f.maxPrice, min_rating: f.minRating,
      max_eta_minutes: f.maxEta, include_closed: !f.openNow, has_offer: f.discount === "any" || undefined,
      offer_starts: f.discount && f.discount !== "any" ? f.discount : undefined, limit: 20,
    }));
  });
  api.get("/restaurants/:id/menu", (req, res) => void res.json(catalog.menu(me(res), req.params.id)));

  const qty = z.number().int().min(0).max(50);
  api.get("/cart", async (_req, res) => void res.json(await orders.cart(me(res))));
  api.post("/cart/items", async (req, res) => {
    const b = z.object({ dishId: z.string(), qty: qty.default(1), replace: z.boolean().default(false) }).parse(req.body);
    res.json(await orders.setItem(me(res), b.dishId, b.qty, "add", b.replace));
  });
  api.patch("/cart/items/:dishId", async (req, res) =>
    void res.json(await orders.setItem(me(res), req.params.dishId, z.object({ qty }).parse(req.body).qty, "set")));
  api.delete("/cart/items/:dishId", async (req, res) => void res.json(await orders.setItem(me(res), req.params.dishId, 0, "set")));
  api.post("/orders/preview", async (_req, res) => void res.json(await orders.preview(me(res))));
  api.post("/orders", async (req, res) => {
    const b = z.object({ confirmationId: z.string(), confirmHighValue: z.boolean().default(false) }).parse(req.body);
    res.json(await orders.place(me(res), b.confirmationId, b.confirmHighValue));
  });

  api.get("/orders", async (_req, res) => void res.json(await orders.list(me(res))));
  api.get("/orders/events", (_req, res) => {
    const send = sse(res);
    const listener = (order: unknown) => send({ type: "order", order } as any);
    const channel = `user:${me(res).id}`;
    orders.events.on(channel, listener);
    res.on("close", () => orders.events.off(channel, listener));
  });
  api.get("/orders/:id", async (req, res) => void res.json(await orders.get(me(res), req.params.id)));
  api.post("/orders/:id/cancel", async (req, res) => void res.json(await orders.cancel(me(res), req.params.id)));

  api.post("/orders/:id/advance", async (req, res) => void res.json(await orders.advance(me(res), req.params.id)));

  api.post("/mcp-token", async (req, res) => {
    const base = config.publicUrl ?? `${req.protocol}://${req.get("host")}`;
    res.json({ url: `${base}/mcp`, token: await auth.issueToken(me(res).id) });
  });
  api.get("/chats", async (_req, res) => void res.json(await genie.list(me(res))));
  api.delete("/chats/:id", async (req, res) => {
    await genie.remove(me(res), req.params.id);
    res.json({ ok: true });
  });
  api.get("/chat/:conversationId", async (req, res) => void res.json(await genie.history(me(res), req.params.conversationId)));
  api.post("/chat", rateLimit(30), async (req, res) => {
    const b = z.object({ conversationId: z.string().min(1).max(64), message: z.string().trim().min(1).max(1000), language: z.enum(LANGUAGES).default("auto") }).parse(req.body);
    const send = sse(res);
    try {
      await genie.chat(me(res), b.conversationId, b.message, send, b.language);
    } catch (e) {
      console.error(e);
      send({ type: "error", message: "Genie hit a problem. Please try again." } as any);
    }
    res.end();
  });
  api.use((_req, _res, next) => next(new AppError("not_found", "No such endpoint", 404)));
  app.use("/api", api);

  const dist = fileURLToPath(new URL("../dist", import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get("/{*path}", (_req, res) => res.sendFile("index.html", { root: dist }));
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return void res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err instanceof ZodError) {
      const message = err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      return void res.status(400).json({ error: { code: "invalid_input", message } });
    }
    if (err.status && err.status < 500) return void res.status(err.status).json({ error: { code: "bad_request", message: "Invalid request" } });
    console.error(err);
    res.status(500).json({ error: { code: "internal", message: "Something went wrong" } });
  });
  return app;
}
