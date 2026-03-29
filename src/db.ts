import pg from "pg";

const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/context_vault",
});

export async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id          TEXT PRIMARY KEY,
      email       TEXT UNIQUE NOT NULL,
      name        TEXT NOT NULL,
      password    TEXT NOT NULL,
      api_key     TEXT UNIQUE NOT NULL,
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS entries (
      id          TEXT PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id),
      namespace   TEXT NOT NULL DEFAULT 'default',
      key         TEXT NOT NULL,
      value       TEXT NOT NULL,
      source      TEXT NOT NULL DEFAULT 'unknown',
      tags        JSONB NOT NULL DEFAULT '[]',
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE(user_id, namespace, key)
    );

    CREATE INDEX IF NOT EXISTS idx_entries_user ON entries(user_id);
    CREATE INDEX IF NOT EXISTS idx_entries_namespace ON entries(namespace);
    CREATE INDEX IF NOT EXISTS idx_entries_tags ON entries USING GIN (tags);

    CREATE TABLE IF NOT EXISTS conversations (
      id              TEXT PRIMARY KEY,
      user_id         TEXT NOT NULL REFERENCES users(id),
      title           TEXT NOT NULL,
      summary         TEXT NOT NULL,
      key_points      JSONB NOT NULL DEFAULT '[]',
      open_questions  JSONB NOT NULL DEFAULT '[]',
      decisions       JSONB NOT NULL DEFAULT '[]',
      source          TEXT NOT NULL DEFAULT 'unknown',
      tags            JSONB NOT NULL DEFAULT '[]',
      created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_conv_user ON conversations(user_id);
    CREATE INDEX IF NOT EXISTS idx_conv_tags ON conversations USING GIN (tags);
    CREATE INDEX IF NOT EXISTS idx_conv_created_at ON conversations(created_at DESC);

    CREATE TABLE IF NOT EXISTS oauth_clients (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      client_secret TEXT NOT NULL,
      redirect_uris JSONB NOT NULL DEFAULT '[]',
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS oauth_codes (
      code        TEXT PRIMARY KEY,
      client_id   TEXT NOT NULL REFERENCES oauth_clients(id),
      user_id     TEXT NOT NULL REFERENCES users(id),
      redirect_uri TEXT NOT NULL,
      expires_at  TIMESTAMPTZ NOT NULL,
      used        BOOLEAN NOT NULL DEFAULT false
    );

    CREATE TABLE IF NOT EXISTS oauth_tokens (
      token       TEXT PRIMARY KEY,
      client_id   TEXT NOT NULL REFERENCES oauth_clients(id),
      user_id     TEXT NOT NULL REFERENCES users(id),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_user ON oauth_tokens(user_id);
  `);
}

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function shortId(): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let id = "";
  for (let i = 0; i < 6; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

// --- Entries ---

export interface Entry {
  id: string;
  namespace: string;
  key: string;
  value: string;
  source: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

function rowToEntry(row: Record<string, unknown>): Entry {
  return {
    id: row.id as string,
    namespace: row.namespace as string,
    key: row.key as string,
    value: row.value as string,
    source: row.source as string,
    tags: row.tags as string[],
    created_at: (row.created_at as Date).toISOString(),
    updated_at: (row.updated_at as Date).toISOString(),
  };
}

export async function store(userId: string, namespace: string, key: string, value: string, source: string, tags: string[]): Promise<Entry> {
  const id = newId();
  const { rows } = await pool.query(
    `INSERT INTO entries (id, user_id, namespace, key, value, source, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, namespace, key) DO UPDATE SET
       value = EXCLUDED.value, source = EXCLUDED.source, tags = EXCLUDED.tags, updated_at = now()
     RETURNING *`,
    [id, userId, namespace, key, value, source, JSON.stringify(tags)]
  );
  return rowToEntry(rows[0]);
}

export async function get(userId: string, namespace: string, key: string): Promise<Entry | null> {
  const { rows } = await pool.query(
    "SELECT * FROM entries WHERE user_id = $1 AND namespace = $2 AND key = $3",
    [userId, namespace, key]
  );
  return rows[0] ? rowToEntry(rows[0]) : null;
}

export async function update(userId: string, namespace: string, key: string, updates: { value?: string; source?: string; tags?: string[] }): Promise<Entry | null> {
  const existing = await get(userId, namespace, key);
  if (!existing) return null;
  const { rows } = await pool.query(
    `UPDATE entries SET value = $1, source = $2, tags = $3, updated_at = now()
     WHERE user_id = $4 AND namespace = $5 AND key = $6 RETURNING *`,
    [updates.value ?? existing.value, updates.source ?? existing.source, JSON.stringify(updates.tags ?? existing.tags), userId, namespace, key]
  );
  return rowToEntry(rows[0]);
}

export async function remove(userId: string, namespace: string, key: string): Promise<boolean> {
  const result = await pool.query("DELETE FROM entries WHERE user_id = $1 AND namespace = $2 AND key = $3", [userId, namespace, key]);
  return (result.rowCount ?? 0) > 0;
}

export async function list(userId: string, namespace?: string, source?: string, tag?: string, limit = 50, offset = 0): Promise<Entry[]> {
  const conditions = ["user_id = $1"];
  const params: unknown[] = [userId];
  let i = 2;
  if (namespace) { conditions.push(`namespace = $${i++}`); params.push(namespace); }
  if (source) { conditions.push(`source = $${i++}`); params.push(source); }
  if (tag) { conditions.push(`tags @> $${i++}::jsonb`); params.push(JSON.stringify([tag])); }
  params.push(limit, offset);
  const { rows } = await pool.query(
    `SELECT * FROM entries WHERE ${conditions.join(" AND ")} ORDER BY updated_at DESC LIMIT $${i++} OFFSET $${i++}`,
    params
  );
  return rows.map(rowToEntry);
}

export async function search(userId: string, query: string, namespace?: string, limit = 20): Promise<Entry[]> {
  const pattern = `%${query}%`;
  const params: unknown[] = [userId, pattern, pattern];
  let i = 4;
  let nsClause = "";
  if (namespace) { nsClause = ` AND namespace = $${i++}`; params.push(namespace); }
  params.push(limit);
  const { rows } = await pool.query(
    `SELECT * FROM entries WHERE user_id = $1 AND (key ILIKE $2 OR value ILIKE $3)${nsClause} ORDER BY updated_at DESC LIMIT $${i}`,
    params
  );
  return rows.map(rowToEntry);
}

export async function listNamespaces(userId: string): Promise<string[]> {
  const { rows } = await pool.query("SELECT DISTINCT namespace FROM entries WHERE user_id = $1 ORDER BY namespace", [userId]);
  return rows.map((r: { namespace: string }) => r.namespace);
}

// --- Conversations ---

export interface Conversation {
  id: string;
  title: string;
  summary: string;
  key_points: string[];
  open_questions: string[];
  decisions: string[];
  source: string;
  tags: string[];
  created_at: string;
}

function rowToConversation(row: Record<string, unknown>): Conversation {
  return {
    id: row.id as string,
    title: row.title as string,
    summary: row.summary as string,
    key_points: row.key_points as string[],
    open_questions: row.open_questions as string[],
    decisions: row.decisions as string[],
    source: row.source as string,
    tags: row.tags as string[],
    created_at: (row.created_at as Date).toISOString(),
  };
}

export async function saveChat(userId: string, data: {
  title: string; summary: string; key_points: string[]; open_questions: string[];
  decisions: string[]; source: string; tags: string[];
}): Promise<Conversation> {
  const id = shortId();
  const { rows } = await pool.query(
    `INSERT INTO conversations (id, user_id, title, summary, key_points, open_questions, decisions, source, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [id, userId, data.title, data.summary, JSON.stringify(data.key_points), JSON.stringify(data.open_questions), JSON.stringify(data.decisions), data.source, JSON.stringify(data.tags)]
  );
  return rowToConversation(rows[0]);
}

export async function getChat(userId: string, id: string): Promise<Conversation | null> {
  const { rows } = await pool.query("SELECT * FROM conversations WHERE id = $1 AND user_id = $2", [id, userId]);
  return rows[0] ? rowToConversation(rows[0]) : null;
}

export async function listChats(userId: string, source?: string, tag?: string, limit = 30): Promise<Conversation[]> {
  const conditions = ["user_id = $1"];
  const params: unknown[] = [userId];
  let i = 2;
  if (source) { conditions.push(`source = $${i++}`); params.push(source); }
  if (tag) { conditions.push(`tags @> $${i++}::jsonb`); params.push(JSON.stringify([tag])); }
  params.push(limit);
  const { rows } = await pool.query(
    `SELECT * FROM conversations WHERE ${conditions.join(" AND ")} ORDER BY created_at DESC LIMIT $${i}`,
    params
  );
  return rows.map(rowToConversation);
}

export async function searchChats(userId: string, query: string, limit = 20): Promise<Conversation[]> {
  const pattern = `%${query}%`;
  const { rows } = await pool.query(
    `SELECT * FROM conversations WHERE user_id = $1 AND (title ILIKE $2 OR summary ILIKE $3)
     ORDER BY created_at DESC LIMIT $4`,
    [userId, pattern, pattern, limit]
  );
  return rows.map(rowToConversation);
}

export async function deleteChat(userId: string, id: string): Promise<boolean> {
  const result = await pool.query("DELETE FROM conversations WHERE id = $1 AND user_id = $2", [id, userId]);
  return (result.rowCount ?? 0) > 0;
}

export async function stats(userId: string): Promise<{
  totalEntries: number; namespaceCount: number; totalConversations: number;
  sourceBreakdown: { source: string; count: number }[];
}> {
  const [total, nsCount, convCount, sources] = await Promise.all([
    pool.query("SELECT COUNT(*)::int AS count FROM entries WHERE user_id = $1", [userId]),
    pool.query("SELECT COUNT(DISTINCT namespace)::int AS count FROM entries WHERE user_id = $1", [userId]),
    pool.query("SELECT COUNT(*)::int AS count FROM conversations WHERE user_id = $1", [userId]),
    pool.query(
      `SELECT source, COUNT(*)::int AS count FROM (
        SELECT source FROM entries WHERE user_id = $1 UNION ALL SELECT source FROM conversations WHERE user_id = $1
      ) combined GROUP BY source ORDER BY count DESC`,
      [userId]
    ),
  ]);
  return {
    totalEntries: total.rows[0].count,
    namespaceCount: nsCount.rows[0].count,
    totalConversations: convCount.rows[0].count,
    sourceBreakdown: sources.rows,
  };
}
