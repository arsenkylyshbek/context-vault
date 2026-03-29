import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import * as db from "./db.js";
import * as auth from "./auth.js";
import * as oauth from "./oauth.js";

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.join(__dirname, "../client/dist")));

// --- Auth routes (public) ---

app.post("/api/auth/signup", async (req: Request, res: Response) => {
  const { email, name, password } = req.body;
  if (!email || !name || !password) return res.status(400).json({ error: "email, name, and password are required" });
  if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
  try {
    const user = await auth.signup(email, name, password);
    const token = auth.createToken(user);
    res.status(201).json({ user, token });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "";
    if (msg.includes("duplicate key")) return res.status(409).json({ error: "Email already registered" });
    throw e;
  }
});

app.post("/api/auth/login", async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "email and password are required" });
  const user = await auth.login(email, password);
  if (!user) return res.status(401).json({ error: "Invalid email or password" });
  const token = auth.createToken(user);
  res.json({ user, token });
});

app.get("/api/auth/me", requireAuth, async (req: Request, res: Response) => {
  const user = await auth.getUserById(req.userId!);
  if (!user) return res.status(401).json({ error: "User not found" });
  res.json(user);
});

// --- OAuth routes (public) ---

// GET /oauth/authorize — show login + consent page
app.get("/oauth/authorize", async (req: Request, res: Response) => {
  const { client_id, redirect_uri, response_type, state } = req.query;
  if (response_type !== "code") return res.status(400).send("response_type must be 'code'");
  if (!client_id || !redirect_uri) return res.status(400).send("client_id and redirect_uri required");

  const client = await oauth.getClient(client_id as string);
  if (!client) return res.status(400).send("Unknown client_id");
  if (!client.redirect_uris.includes(redirect_uri as string)) return res.status(400).send("Invalid redirect_uri");

  res.send(`<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ContextVault — Authorize</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: "Inter", -apple-system, sans-serif; background: #0a0a0f; color: #e4e4ed; min-height: 100vh; display: flex; align-items: center; justify-content: center; }
  .card { background: #12121a; border: 1px solid #2a2a3a; border-radius: 16px; padding: 40px; width: 400px; max-width: calc(100vw - 48px); text-align: center; }
  .logo { width: 56px; height: 56px; background: #6366f1; border-radius: 14px; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 26px; color: #fff; margin: 0 auto 16px; }
  h1 { font-size: 24px; font-weight: 700; margin-bottom: 8px; }
  .sub { color: #8888a0; font-size: 14px; margin-bottom: 8px; }
  .app-name { color: #818cf8; font-weight: 600; }
  .form-group { text-align: left; margin-bottom: 14px; }
  label { display: block; font-size: 13px; font-weight: 600; color: #8888a0; margin-bottom: 5px; }
  input { width: 100%; padding: 10px 12px; background: #0e0e16; border: 1px solid #2a2a3a; border-radius: 6px; color: #e4e4ed; font-size: 15px; outline: none; }
  input:focus { border-color: #6366f1; }
  .err { background: rgba(248,113,113,0.1); border: 1px solid rgba(248,113,113,0.3); border-radius: 6px; color: #f87171; padding: 10px; font-size: 13px; margin-bottom: 14px; display: none; }
  .btn { width: 100%; padding: 12px; background: #6366f1; color: #fff; border: none; border-radius: 10px; font-size: 15px; font-weight: 600; cursor: pointer; margin-top: 4px; }
  .btn:hover { background: #818cf8; }
</style></head><body>
<div class="card">
  <div class="logo">V</div>
  <h1>Authorize Access</h1>
  <p class="sub"><span class="app-name">${client.name}</span> wants to access your ContextVault</p>
  <p class="sub" style="margin-bottom: 24px">Log in to continue</p>
  <div class="err" id="err"></div>
  <form method="POST" action="/oauth/authorize" id="f">
    <input type="hidden" name="client_id" value="${client_id}">
    <input type="hidden" name="redirect_uri" value="${redirect_uri}">
    <input type="hidden" name="state" value="${state || ""}">
    <div class="form-group"><label>Email</label><input type="email" name="email" required></div>
    <div class="form-group"><label>Password</label><input type="password" name="password" required></div>
    <button type="submit" class="btn">Authorize</button>
  </form>
</div>
<script>
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const res = await fetch('/oauth/authorize', { method: 'POST', body: new URLSearchParams(fd) });
  if (res.redirected) { window.location.href = res.url; return; }
  const text = await res.text();
  const err = document.getElementById('err');
  err.textContent = text;
  err.style.display = 'block';
});
</script>
</body></html>`);
});

// POST /oauth/authorize — validate credentials, issue code, redirect
app.post("/oauth/authorize", async (req: Request, res: Response) => {
  const { client_id, redirect_uri, state, email, password } = req.body;

  const client = await oauth.getClient(client_id);
  if (!client) return res.status(400).send("Unknown client");

  const user = await auth.login(email, password);
  if (!user) return res.status(401).send("Invalid email or password");

  const code = await oauth.createCode(client_id, user.id, redirect_uri);

  const url = new URL(redirect_uri);
  url.searchParams.set("code", code);
  if (state) url.searchParams.set("state", state);
  res.redirect(url.toString());
});

// POST /oauth/token — exchange code for access token
app.post("/oauth/token", async (req: Request, res: Response) => {
  const { grant_type, code, client_id, client_secret, redirect_uri } = req.body;
  if (grant_type !== "authorization_code") return res.status(400).json({ error: "unsupported_grant_type" });

  const result = await oauth.exchangeCode(code, client_id, client_secret, redirect_uri);
  if (!result) return res.status(400).json({ error: "invalid_grant" });

  res.json({
    access_token: result.accessToken,
    token_type: "Bearer",
    scope: "read write",
  });
});

// --- OAuth client management (requires auth) ---

app.post("/api/oauth/clients", requireAuth, async (req: Request, res: Response) => {
  const { name, redirect_uris } = req.body;
  if (!name || !redirect_uris?.length) return res.status(400).json({ error: "name and redirect_uris required" });
  const client = await oauth.createClient(name, redirect_uris);
  res.status(201).json(client);
});

app.get("/api/oauth/clients", requireAuth, async (_req: Request, res: Response) => {
  res.json(await oauth.listClients());
});

// --- Auth middleware ---

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;

  // API key auth (for MCP / external agents)
  if (header?.startsWith("Bearer cv_secret_") || header?.startsWith("Bearer cv_client_")) {
    // Not a user token, skip
  } else if (header?.startsWith("Bearer cv_oauth_")) {
    // OAuth access token
    const token = header.slice(7);
    oauth.validateToken(token).then((userId) => {
      if (!userId) { res.status(401).json({ error: "Invalid OAuth token" }); return; }
      req.userId = userId;
      next();
    });
    return;
  } else if (header?.startsWith("Bearer cv_")) {
    // API key
    const apiKey = header.slice(7);
    auth.getUserByApiKey(apiKey).then((user) => {
      if (!user) { res.status(401).json({ error: "Invalid API key" }); return; }
      req.userId = user.id;
      next();
    });
    return;
  }

  // JWT auth (for web UI)
  if (header?.startsWith("Bearer ") && !header.startsWith("Bearer cv_")) {
    const token = header.slice(7);
    const payload = auth.verifyToken(token);
    if (!payload) { res.status(401).json({ error: "Invalid token" }); return; }
    req.userId = payload.id;
    next();
    return;
  }

  res.status(401).json({ error: "Authentication required" });
}

// --- Protected API routes ---

app.get("/api/stats", requireAuth, async (req, res) => {
  res.json(await db.stats(req.userId!));
});

app.get("/api/namespaces", requireAuth, async (req, res) => {
  res.json(await db.listNamespaces(req.userId!));
});

app.get("/api/entries", requireAuth, async (req, res) => {
  const { namespace, source, tag, limit, offset } = req.query;
  res.json(await db.list(req.userId!, namespace as string | undefined, source as string | undefined, tag as string | undefined, limit ? Number(limit) : 50, offset ? Number(offset) : 0));
});

app.get("/api/entries/search", requireAuth, async (req, res) => {
  const { q, namespace, limit } = req.query;
  if (!q) return res.status(400).json({ error: "q is required" });
  res.json(await db.search(req.userId!, q as string, namespace as string | undefined, limit ? Number(limit) : 20));
});

app.get("/api/entries/:namespace/:key", requireAuth, async (req, res) => {
  const entry = await db.get(req.userId!, req.params.namespace as string, req.params.key as string);
  if (!entry) return res.status(404).json({ error: "Not found" });
  res.json(entry);
});

app.post("/api/entries", requireAuth, async (req, res) => {
  const { namespace = "default", key, value, source = "web-ui", tags = [] } = req.body;
  if (!key || !value) return res.status(400).json({ error: "key and value are required" });
  res.status(201).json(await db.store(req.userId!, namespace, key, value, source, tags));
});

app.put("/api/entries/:namespace/:key", requireAuth, async (req, res) => {
  const { value, source, tags } = req.body;
  const entry = await db.update(req.userId!, req.params.namespace as string, req.params.key as string, { value, source, tags });
  if (!entry) return res.status(404).json({ error: "Not found" });
  res.json(entry);
});

app.delete("/api/entries/:namespace/:key", requireAuth, async (req, res) => {
  const removed = await db.remove(req.userId!, req.params.namespace as string, req.params.key as string);
  if (!removed) return res.status(404).json({ error: "Not found" });
  res.json({ ok: true });
});

// --- Conversation routes ---

app.get("/api/chats", requireAuth, async (req, res) => {
  const { source, tag, limit } = req.query;
  res.json(await db.listChats(req.userId!, source as string | undefined, tag as string | undefined, limit ? Number(limit) : 30));
});

app.get("/api/chats/search", requireAuth, async (req, res) => {
  const { q, limit } = req.query;
  if (!q) return res.status(400).json({ error: "q is required" });
  res.json(await db.searchChats(req.userId!, q as string, limit ? Number(limit) : 20));
});

app.get("/api/chats/:id", requireAuth, async (req, res) => {
  const chat = await db.getChat(req.userId!, req.params.id as string);
  if (!chat) return res.status(404).json({ error: "Not found" });
  res.json(chat);
});

app.post("/api/chats", requireAuth, async (req, res) => {
  const { title, summary, key_points = [], open_questions = [], decisions = [], source = "web-ui", tags = [] } = req.body;
  if (!title || !summary) return res.status(400).json({ error: "title and summary are required" });
  res.status(201).json(await db.saveChat(req.userId!, { title, summary, key_points, open_questions, decisions, source, tags }));
});

app.delete("/api/chats/:id", requireAuth, async (req, res) => {
  const removed = await db.deleteChat(req.userId!, req.params.id as string);
  if (!removed) return res.status(404).json({ error: "Not found" });
  res.json({ ok: true });
});

// SPA fallback
app.get("/{*splat}", (_req, res) => {
  res.sendFile(path.join(__dirname, "../client/dist/index.html"));
});

const PORT = Number(process.env.PORT) || 4500;

async function main() {
  await db.migrate();
  app.listen(PORT, () => {
    console.log(`ContextVault running at http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
