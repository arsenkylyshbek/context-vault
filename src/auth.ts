import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import pg from "pg";

const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/context_vault",
});

const JWT_SECRET = process.env.JWT_SECRET || "context-vault-dev-secret-change-in-prod";

export interface User {
  id: string;
  email: string;
  name: string;
  api_key: string;
  created_at: string;
}

function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function generateApiKey(): string {
  return "cv_" + crypto.randomBytes(24).toString("hex");
}

export async function signup(email: string, name: string, password: string): Promise<User> {
  const hash = await bcrypt.hash(password, 10);
  const id = newId();
  const apiKey = generateApiKey();
  const { rows } = await pool.query(
    `INSERT INTO users (id, email, name, password, api_key) VALUES ($1, $2, $3, $4, $5)
     RETURNING id, email, name, api_key, created_at`,
    [id, email.toLowerCase(), name, hash, apiKey]
  );
  return rowToUser(rows[0]);
}

export async function login(email: string, password: string): Promise<User | null> {
  const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [email.toLowerCase()]);
  if (!rows[0]) return null;
  const valid = await bcrypt.compare(password, rows[0].password);
  if (!valid) return null;
  return rowToUser(rows[0]);
}

export async function getUserByApiKey(apiKey: string): Promise<User | null> {
  const { rows } = await pool.query(
    "SELECT id, email, name, api_key, created_at FROM users WHERE api_key = $1",
    [apiKey]
  );
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function getUserById(id: string): Promise<User | null> {
  const { rows } = await pool.query(
    "SELECT id, email, name, api_key, created_at FROM users WHERE id = $1",
    [id]
  );
  return rows[0] ? rowToUser(rows[0]) : null;
}

export function createToken(user: User): string {
  return jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "30d" });
}

export function verifyToken(token: string): { id: string; email: string } | null {
  try {
    return jwt.verify(token, JWT_SECRET) as { id: string; email: string };
  } catch {
    return null;
  }
}

function rowToUser(row: Record<string, unknown>): User {
  return {
    id: row.id as string,
    email: row.email as string,
    name: row.name as string,
    api_key: row.api_key as string,
    created_at: (row.created_at as Date).toISOString(),
  };
}
