import crypto from "crypto";
import pg from "pg";

const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/context_vault",
});

export interface OAuthClient {
  id: string;
  name: string;
  client_secret: string;
  redirect_uris: string[];
}

// --- Clients ---

export async function createClient(name: string, redirectUris: string[]): Promise<OAuthClient> {
  const id = "cv_client_" + crypto.randomBytes(12).toString("hex");
  const secret = "cv_secret_" + crypto.randomBytes(24).toString("hex");
  const { rows } = await pool.query(
    `INSERT INTO oauth_clients (id, name, client_secret, redirect_uris)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [id, name, secret, JSON.stringify(redirectUris)]
  );
  return rowToClient(rows[0]);
}

export async function getClient(clientId: string): Promise<OAuthClient | null> {
  const { rows } = await pool.query("SELECT * FROM oauth_clients WHERE id = $1", [clientId]);
  return rows[0] ? rowToClient(rows[0]) : null;
}

export async function listClients(): Promise<OAuthClient[]> {
  const { rows } = await pool.query("SELECT * FROM oauth_clients ORDER BY created_at");
  return rows.map(rowToClient);
}

function rowToClient(row: Record<string, unknown>): OAuthClient {
  return {
    id: row.id as string,
    name: row.name as string,
    client_secret: row.client_secret as string,
    redirect_uris: row.redirect_uris as string[],
  };
}

// --- Authorization codes ---

export async function createCode(clientId: string, userId: string, redirectUri: string): Promise<string> {
  const code = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes
  await pool.query(
    `INSERT INTO oauth_codes (code, client_id, user_id, redirect_uri, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [code, clientId, userId, redirectUri, expiresAt]
  );
  return code;
}

export async function exchangeCode(
  code: string,
  clientId: string,
  clientSecret: string,
  redirectUri: string
): Promise<{ accessToken: string; userId: string } | null> {
  const { rows } = await pool.query(
    `SELECT * FROM oauth_codes WHERE code = $1 AND client_id = $2 AND redirect_uri = $3 AND used = false AND expires_at > now()`,
    [code, clientId, redirectUri]
  );
  if (!rows[0]) return null;

  // Verify client secret
  const client = await getClient(clientId);
  if (!client || client.client_secret !== clientSecret) return null;

  // Mark code as used
  await pool.query("UPDATE oauth_codes SET used = true WHERE code = $1", [code]);

  // Create access token
  const token = "cv_oauth_" + crypto.randomBytes(32).toString("hex");
  await pool.query(
    `INSERT INTO oauth_tokens (token, client_id, user_id) VALUES ($1, $2, $3)`,
    [token, clientId, rows[0].user_id]
  );

  return { accessToken: token, userId: rows[0].user_id as string };
}

// --- Token validation ---

export async function validateToken(token: string): Promise<string | null> {
  const { rows } = await pool.query(
    "SELECT user_id FROM oauth_tokens WHERE token = $1",
    [token]
  );
  return rows[0] ? (rows[0].user_id as string) : null;
}
