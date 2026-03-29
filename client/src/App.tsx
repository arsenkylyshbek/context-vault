import { useState, useEffect, useCallback } from "react";
import { api, clearToken, type User, type Entry, type Conversation, type Stats } from "./api";
import AuthPage from "./AuthPage";
import "./App.css";

const SOURCE_COLORS: Record<string, string> = {
  claude: "claude",
  chatgpt: "chatgpt",
  gemini: "gemini",
  "web-ui": "web-ui",
};

function SourceBadge({ source }: { source: string }) {
  const cls = SOURCE_COLORS[source.toLowerCase()] || "default";
  return <span className={`source-badge ${cls}`}>{source}</span>;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// --- Entry Modal ---

function EntryModal({
  entry,
  onClose,
  onSaved,
}: {
  entry?: Entry | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [namespace, setNamespace] = useState(entry?.namespace || "default");
  const [key, setKey] = useState(entry?.key || "");
  const [value, setValue] = useState(entry?.value || "");
  const [source, setSource] = useState(entry?.source || "web-ui");
  const [tags, setTags] = useState(entry?.tags.join(", ") || "");
  const [saving, setSaving] = useState(false);
  const isEdit = !!entry;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const tagArr = tags.split(",").map((t) => t.trim()).filter(Boolean);
    try {
      if (isEdit) {
        await api.update(entry.namespace, entry.key, { value, source, tags: tagArr });
      } else {
        await api.create({ namespace, key, value, source, tags: tagArr });
      }
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>{isEdit ? "Edit Entry" : "New Entry"}</h2>
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Namespace</label>
            <input value={namespace} onChange={(e) => setNamespace(e.target.value)} disabled={isEdit} placeholder="default" />
          </div>
          <div className="form-group">
            <label>Key</label>
            <input value={key} onChange={(e) => setKey(e.target.value)} disabled={isEdit} placeholder="e.g. architecture-notes" required />
          </div>
          <div className="form-group">
            <label>Value</label>
            <textarea value={value} onChange={(e) => setValue(e.target.value)} placeholder="Content to store..." required />
          </div>
          <div className="form-group">
            <label>Source</label>
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="web-ui" />
          </div>
          <div className="form-group">
            <label>Tags (comma-separated)</label>
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="e.g. notes, architecture" />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : isEdit ? "Update" : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// --- Entry Detail ---

function DetailPanel({
  entry, onClose, onEdit, onDelete,
}: {
  entry: Entry; onClose: () => void; onEdit: () => void; onDelete: () => void;
}) {
  return (
    <div className="detail-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2>{entry.key}</h2>
          <div className="detail-meta">
            <span className="entry-namespace">{entry.namespace}</span>
            <SourceBadge source={entry.source} />
            {entry.tags.map((t) => <span key={t} className="tag">{t}</span>)}
            <span className="time-ago">Updated {timeAgo(entry.updated_at)}</span>
          </div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
      </div>
      <div className="detail-value">{entry.value}</div>
      <div className="detail-actions">
        <button className="btn btn-ghost btn-sm" onClick={onEdit}>Edit</button>
        <button className="btn btn-danger btn-sm" onClick={onDelete}>Delete</button>
      </div>
    </div>
  );
}

// --- Use In dropdown ---

function buildFullPrompt(chat: Conversation): string {
  const parts = [
    `Here's context from a previous conversation titled "${chat.title}" (originally in ${chat.source}):\n`,
    chat.summary,
  ];
  if (chat.key_points.length) parts.push("\nKey points:\n" + chat.key_points.map((p) => `- ${p}`).join("\n"));
  if (chat.decisions.length) parts.push("\nDecisions made:\n" + chat.decisions.map((d) => `- ${d}`).join("\n"));
  if (chat.open_questions.length) parts.push("\nOpen questions:\n" + chat.open_questions.map((q) => `- ${q}`).join("\n"));
  parts.push("\nPlease continue from where this left off.");
  return parts.join("\n");
}

const AGENTS = [
  { name: "Claude Desktop", hint: "Copies command to paste into chat", icon: "C", type: "mcp" as const },
  { name: "Claude Code", hint: "Copies command to paste into chat", icon: "C", type: "mcp" as const },
  { name: "ChatGPT", hint: "Copies full context as a message", icon: "G", type: "paste" as const },
  { name: "Gemini", hint: "Copies full context as a message", icon: "G", type: "paste" as const },
  { name: "Copy full context", hint: "For any other agent or tool", icon: "#", type: "paste" as const },
  { name: "Copy ID only", hint: "For MCP-connected agents", icon: "#", type: "id" as const },
];

function UseInButton({ chat }: { chat: Conversation }) {
  const [open, setOpen] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  function handlePick(agent: typeof AGENTS[number], idx: number) {
    let text: string;
    if (agent.type === "mcp") {
      text = `load ${chat.id} from context vault`;
    } else if (agent.type === "id") {
      text = chat.id;
    } else {
      text = buildFullPrompt(chat);
    }
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => { setCopiedIdx(null); setOpen(false); }, 1500);
  }

  return (
    <div className="use-in-wrapper">
      <button className="btn btn-accent" onClick={() => setOpen(!open)}>
        Use context in <span style={{ marginLeft: 4, fontSize: 12 }}>{open ? "\u25B2" : "\u25BC"}</span>
      </button>
      {open && (
        <div className="use-in-dropdown">
          {AGENTS.map((agent, i) => (
            <button key={agent.name} className="use-in-option" onClick={() => handlePick(agent, i)}>
              <span className="use-in-icon">{agent.icon}</span>
              <span className="use-in-label">
                <span>{agent.name}</span>
                <span className="use-in-hint">
                  {copiedIdx === i ? "Copied!" : agent.hint}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// --- Chat Detail ---

function ChatDetail({
  chat, onClose, onDelete,
}: {
  chat: Conversation; onClose: () => void; onDelete: () => void;
}) {
  return (
    <div className="detail-panel">
      <div className="detail-header">
        <button className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
      </div>

      <h2>{chat.title}</h2>
      <div className="detail-meta">
        <span className="chat-id-inline">ID: {chat.id}</span>
        <SourceBadge source={chat.source} />
        {chat.tags.map((t) => <span key={t} className="tag">{t}</span>)}
        <span className="time-ago">{timeAgo(chat.created_at)}</span>
      </div>

      <UseInButton chat={chat} />

      <div className="detail-value">{chat.summary}</div>

      {chat.key_points.length > 0 && (
        <div className="chat-section">
          <h3>Key Points</h3>
          <ul>{chat.key_points.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}
      {chat.decisions.length > 0 && (
        <div className="chat-section">
          <h3>Decisions</h3>
          <ul>{chat.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </div>
      )}
      {chat.open_questions.length > 0 && (
        <div className="chat-section">
          <h3>Open Questions</h3>
          <ul>{chat.open_questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </div>
      )}

      <div className="detail-actions">
        <button className="btn btn-danger btn-sm" onClick={onDelete}>Delete</button>
      </div>
    </div>
  );
}

// --- Main App ---

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    const token = localStorage.getItem("cv_token");
    if (!token) { setAuthChecked(true); return; }
    api.me().then((u) => setUser(u)).catch(() => clearToken()).finally(() => setAuthChecked(true));
  }, []);

  if (!authChecked) return null;
  if (!user) return <AuthPage onAuth={setUser} />;

  return <Dashboard user={user} onLogout={() => { clearToken(); setUser(null); }} />;
}

function ApiKeyModal({ apiKey, onClose }: { apiKey: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(apiKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Your API Key</h2>
        <p style={{ color: "var(--text-dim)", fontSize: 14, marginBottom: 16 }}>
          Use this key to connect AI agents (Claude Desktop, MCP clients) to your vault.
        </p>
        <div className="api-key-box" onClick={copy}>
          <code>{apiKey}</code>
          <span className="api-key-copy">{copied ? "Copied!" : "Click to copy"}</span>
        </div>
        <p style={{ color: "var(--text-muted)", fontSize: 13, marginTop: 16 }}>
          Add to your Claude Desktop config as <code style={{ fontSize: 12 }}>CONTEXT_VAULT_API_KEY</code> env var.
        </p>
        <div className="form-actions">
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function Dashboard({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [showApiKey, setShowApiKey] = useState(false);
  const [tab, setTab] = useState<"entries" | "chats">("chats");
  const [stats, setStats] = useState<Stats | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [chats, setChats] = useState<Conversation[]>([]);
  const [namespaces, setNamespaces] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [nsFilter, setNsFilter] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editEntry, setEditEntry] = useState<Entry | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<Entry | null>(null);
  const [selectedChat, setSelectedChat] = useState<Conversation | null>(null);

  const load = useCallback(async () => {
    const [s, ns] = await Promise.all([api.stats(), api.namespaces()]);
    setStats(s);
    setNamespaces(ns);
  }, []);

  const loadEntries = useCallback(async () => {
    if (search.trim()) {
      setEntries(await api.search(search, nsFilter || undefined));
    } else {
      setEntries(await api.entries({ namespace: nsFilter || undefined }));
    }
  }, [search, nsFilter]);

  const loadChats = useCallback(async () => {
    if (search.trim()) {
      setChats(await api.searchChats(search));
    } else {
      setChats(await api.chats());
    }
  }, [search]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (tab === "entries") loadEntries();
    else loadChats();
  }, [tab, loadEntries, loadChats]);

  function refresh() {
    load();
    if (tab === "entries") loadEntries();
    else loadChats();
  }

  async function handleDeleteEntry(entry: Entry) {
    await api.delete(entry.namespace, entry.key);
    setSelectedEntry(null);
    refresh();
  }

  async function handleDeleteChat(chat: Conversation) {
    await api.deleteChat(chat.id);
    setSelectedChat(null);
    refresh();
  }

  return (
    <div className="app">
      <header className="header">
        <div className="header-left">
          <div className="logo">V</div>
          <h1>ContextVault <span>/ shared AI memory</span></h1>
        </div>
        <div className="header-right">
          {tab === "entries" && (
            <button className="btn btn-primary" onClick={() => { setEditEntry(null); setShowModal(true); }}>
              + New Entry
            </button>
          )}
          <button className="btn btn-ghost btn-sm" onClick={() => setShowApiKey(true)}>API Key</button>
          <span className="user-name">{user.name}</span>
          <button className="btn btn-ghost btn-sm" onClick={onLogout}>Log out</button>
        </div>
      </header>

      {/* Stats */}
      <div className="stats-row">
        <div className="stat-card">
          <div className="label">Conversations</div>
          <div className="value">{stats?.totalConversations ?? "-"}</div>
        </div>
        <div className="stat-card">
          <div className="label">Entries</div>
          <div className="value">{stats?.totalEntries ?? "-"}</div>
        </div>
        <div className="stat-card">
          <div className="label">Namespaces</div>
          <div className="value">{stats?.namespaceCount ?? "-"}</div>
        </div>
        <div className="stat-card">
          <div className="label">Sources</div>
          <div className="source-list">
            {stats?.sourceBreakdown.map((s) => (
              <SourceBadge key={s.source} source={`${s.source} (${s.count})`} />
            ))}
            {(!stats || stats.sourceBreakdown.length === 0) && (
              <span style={{ color: "var(--text-muted)", fontSize: 14 }}>No data yet</span>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs">
        <button className={`tab ${tab === "chats" ? "active" : ""}`} onClick={() => { setTab("chats"); setSearch(""); }}>
          Conversations
        </button>
        <button className={`tab ${tab === "entries" ? "active" : ""}`} onClick={() => { setTab("entries"); setSearch(""); }}>
          Entries
        </button>
      </div>

      {/* Toolbar */}
      <div className="toolbar">
        <div className="search-box">
          <span className="search-icon">&#128269;</span>
          <input
            placeholder={tab === "chats" ? "Search conversations..." : "Search entries..."}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {tab === "entries" && (
          <select className="filter-select" value={nsFilter} onChange={(e) => setNsFilter(e.target.value)}>
            <option value="">All namespaces</option>
            {namespaces.map((ns) => <option key={ns} value={ns}>{ns}</option>)}
          </select>
        )}
      </div>

      {/* === CHATS TAB === */}
      {tab === "chats" && (
        <>
          {selectedChat && (
            <ChatDetail
              chat={selectedChat}
              onClose={() => setSelectedChat(null)}
              onDelete={() => handleDeleteChat(selectedChat)}
            />
          )}

          {chats.length === 0 ? (
            <div className="empty">
              <div className="icon">&#128172;</div>
              <p>No saved conversations yet.</p>
              <p style={{ color: "var(--text-muted)", fontSize: 13, marginTop: 8 }}>
                Tell any connected AI agent "save this chat to vault" and it'll appear here.
              </p>
            </div>
          ) : (
            <div className="chat-list">
              {chats.map((c) => (
                <div key={c.id} className="chat-card" onClick={() => setSelectedChat(c)}>
                  <div className="chat-card-header">
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span className="chat-id-badge">{c.id}</span>
                      <span className="chat-card-title">{c.title}</span>
                    </div>
                    <div className="chat-card-meta">
                      <SourceBadge source={c.source} />
                      <span className="time-ago">{timeAgo(c.created_at)}</span>
                    </div>
                  </div>
                  <div className="chat-card-summary">{c.summary}</div>
                  <div className="chat-card-footer">
                    <span onClick={(e) => e.stopPropagation()}>
                      <UseInButton chat={c} />
                    </span>
                    {c.tags.map((t) => <span key={t} className="tag">{t}</span>)}
                    {c.key_points.length > 0 && (
                      <span className="chat-card-count">{c.key_points.length} key point{c.key_points.length > 1 ? "s" : ""}</span>
                    )}
                    {c.open_questions.length > 0 && (
                      <span className="chat-card-count">{c.open_questions.length} open Q</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* === ENTRIES TAB === */}
      {tab === "entries" && (
        <>
          {selectedEntry && (
            <DetailPanel
              entry={selectedEntry}
              onClose={() => setSelectedEntry(null)}
              onEdit={() => { setEditEntry(selectedEntry); setShowModal(true); }}
              onDelete={() => handleDeleteEntry(selectedEntry)}
            />
          )}

          {entries.length === 0 ? (
            <div className="empty">
              <div className="icon">&#128466;</div>
              <p>No entries yet. Store context from any AI agent or add one manually.</p>
              <button className="btn btn-primary" onClick={() => { setEditEntry(null); setShowModal(true); }}>
                Create First Entry
              </button>
            </div>
          ) : (
            <div className="entries-table">
              <table>
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Value</th>
                    <th>Source</th>
                    <th>Tags</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id} onClick={() => setSelectedEntry(e)} style={{ cursor: "pointer" }}>
                      <td>
                        <div className="entry-key">{e.key}</div>
                        <div className="entry-namespace">{e.namespace}</div>
                      </td>
                      <td><div className="entry-value">{e.value}</div></td>
                      <td><SourceBadge source={e.source} /></td>
                      <td>{e.tags.map((t) => <span key={t} className="tag">{t}</span>)}</td>
                      <td><span className="time-ago">{timeAgo(e.updated_at)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Modal */}
      {showModal && (
        <EntryModal entry={editEntry} onClose={() => setShowModal(false)} onSaved={refresh} />
      )}
      {showApiKey && (
        <ApiKeyModal apiKey={user.api_key} onClose={() => setShowApiKey(false)} />
      )}
    </div>
  );
}
