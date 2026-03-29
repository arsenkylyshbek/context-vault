export interface User {
  id: string;
  email: string;
  name: string;
  api_key: string;
  created_at: string;
}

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

export interface Stats {
  totalEntries: number;
  namespaceCount: number;
  totalConversations: number;
  sourceBreakdown: { source: string; count: number }[];
}

const BASE = "/api";

function getToken(): string | null {
  return localStorage.getItem("cv_token");
}

export function setToken(token: string) {
  localStorage.setItem("cv_token", token);
}

export function clearToken() {
  localStorage.removeItem("cv_token");
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, { headers, ...init });
  if (res.status === 401) {
    clearToken();
    window.location.reload();
    throw new Error("Unauthorized");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  // Auth
  signup: (email: string, name: string, password: string) =>
    request<{ user: User; token: string }>("/auth/signup", {
      method: "POST", body: JSON.stringify({ email, name, password }),
    }),
  login: (email: string, password: string) =>
    request<{ user: User; token: string }>("/auth/login", {
      method: "POST", body: JSON.stringify({ email, password }),
    }),
  me: () => request<User>("/auth/me"),

  // Data
  stats: () => request<Stats>("/stats"),
  namespaces: () => request<string[]>("/namespaces"),
  entries: (params?: { namespace?: string; source?: string; tag?: string }) => {
    const sp = new URLSearchParams();
    if (params?.namespace) sp.set("namespace", params.namespace);
    if (params?.source) sp.set("source", params.source);
    if (params?.tag) sp.set("tag", params.tag);
    const qs = sp.toString();
    return request<Entry[]>(`/entries${qs ? "?" + qs : ""}`);
  },
  search: (q: string, namespace?: string) => {
    const sp = new URLSearchParams({ q });
    if (namespace) sp.set("namespace", namespace);
    return request<Entry[]>(`/entries/search?${sp}`);
  },
  create: (data: { namespace?: string; key: string; value: string; source?: string; tags?: string[] }) =>
    request<Entry>("/entries", { method: "POST", body: JSON.stringify(data) }),
  update: (namespace: string, key: string, data: { value?: string; source?: string; tags?: string[] }) =>
    request<Entry>(`/entries/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`, {
      method: "PUT", body: JSON.stringify(data),
    }),
  delete: (namespace: string, key: string) =>
    request<{ ok: boolean }>(`/entries/${encodeURIComponent(namespace)}/${encodeURIComponent(key)}`, { method: "DELETE" }),

  chats: (source?: string, tag?: string) => {
    const sp = new URLSearchParams();
    if (source) sp.set("source", source);
    if (tag) sp.set("tag", tag);
    const qs = sp.toString();
    return request<Conversation[]>(`/chats${qs ? "?" + qs : ""}`);
  },
  searchChats: (q: string) => request<Conversation[]>(`/chats/search?q=${encodeURIComponent(q)}`),
  deleteChat: (id: string) => request<{ ok: boolean }>(`/chats/${id}`, { method: "DELETE" }),
};
