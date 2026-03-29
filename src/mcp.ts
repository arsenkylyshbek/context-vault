import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as db from "./db.js";
import * as auth from "./auth.js";

const API_KEY = process.env.CONTEXT_VAULT_API_KEY;
if (!API_KEY) {
  console.error("CONTEXT_VAULT_API_KEY env var is required. Get it from your ContextVault settings.");
  process.exit(1);
}

let userId: string;

const server = new McpServer({
  name: "context-vault",
  version: "1.0.0",
});

server.tool(
  "store",
  "Save a conversation or context to the vault. Summarize the conversation into structured fields. Returns a short ID the user can paste into any other AI agent to load the full context.",
  {
    title: z.string().describe("Short title for the conversation"),
    summary: z.string().describe("A concise summary of what was discussed"),
    key_points: z.array(z.string()).default([]).describe("Bullet-point takeaways"),
    open_questions: z.array(z.string()).default([]).describe("Unresolved questions to pick up later"),
    decisions: z.array(z.string()).default([]).describe("Decisions that were made"),
    source: z.string().default("unknown").describe("Which model is saving this (claude, chatgpt, gemini)"),
    tags: z.array(z.string()).default([]).describe("Tags for categorization"),
  },
  async (args) => {
    const conv = await db.saveChat(userId, args);
    return {
      content: [{
        type: "text",
        text: `Chat saved!\n\nID: ${conv.id}\n\nShare this ID with any other AI agent. They can say: "load ${conv.id} from context vault"`,
      }],
    };
  }
);

server.tool(
  "load",
  "Load a saved conversation by its ID. Use this when the user gives you an ID from a previous chat saved by any AI agent (Claude, ChatGPT, Gemini, etc).",
  {
    id: z.string().describe("The conversation ID (e.g. 'k7x3mp')"),
  },
  async ({ id }) => {
    const chat = await db.getChat(userId, id);
    if (!chat) return { content: [{ type: "text", text: `No conversation found with ID "${id}".` }], isError: true };
    const text = [
      `# ${chat.title}`,
      `*Saved by ${chat.source} on ${chat.created_at}*`,
      "",
      chat.summary,
      "",
      chat.key_points.length ? "## Key Points\n" + chat.key_points.map((p) => `- ${p}`).join("\n") : "",
      chat.decisions.length ? "## Decisions\n" + chat.decisions.map((d) => `- ${d}`).join("\n") : "",
      chat.open_questions.length ? "## Open Questions\n" + chat.open_questions.map((q) => `- ${q}`).join("\n") : "",
    ].filter(Boolean).join("\n");
    return { content: [{ type: "text", text }] };
  }
);

server.tool(
  "list",
  "List saved conversations with their IDs.",
  {
    source: z.string().optional().describe("Filter by source model"),
    tag: z.string().optional(),
    limit: z.number().default(20),
  },
  async ({ source, tag, limit }) => {
    const chats = await db.listChats(userId, source, tag, limit);
    if (chats.length === 0) return { content: [{ type: "text", text: "No saved conversations yet." }] };
    const formatted = chats.map((c) =>
      `**${c.id}** — ${c.title} (${c.source}, ${c.created_at})`
    ).join("\n");
    return { content: [{ type: "text", text: formatted }] };
  }
);

server.tool(
  "search",
  "Search saved conversations by keyword.",
  {
    query: z.string().describe("Topic or keyword to search for"),
    limit: z.number().default(10),
  },
  async ({ query, limit }) => {
    const results = await db.searchChats(userId, query, limit);
    if (results.length === 0) return { content: [{ type: "text", text: `No conversations matching "${query}".` }] };
    const formatted = results.map((c) =>
      `**${c.id}** — ${c.title} (${c.source})\n${c.summary.slice(0, 150)}...`
    ).join("\n\n");
    return { content: [{ type: "text", text: formatted }] };
  }
);

server.tool(
  "delete",
  "Delete a saved conversation by ID.",
  {
    id: z.string().describe("The conversation ID to delete"),
  },
  async ({ id }) => {
    const removed = await db.deleteChat(userId, id);
    if (!removed) return { content: [{ type: "text", text: `No conversation found with ID "${id}".` }], isError: true };
    return { content: [{ type: "text", text: `Deleted conversation ${id}.` }] };
  }
);

async function main() {
  await db.migrate();

  const user = await auth.getUserByApiKey(API_KEY!);
  if (!user) {
    console.error("Invalid API key. Sign up at your ContextVault instance and use the API key from settings.");
    process.exit(1);
  }
  userId = user.id;
  console.error(`ContextVault MCP: authenticated as ${user.email}`);

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
