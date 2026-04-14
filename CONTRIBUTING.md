# Contributing to ContextVault

Thank you for your interest in contributing to ContextVault! This document outlines the process for contributing to this project.

## Development Setup

Prerequisites: Node.js 20+, PostgreSQL running locally.

```bash
# Clone the repository
git clone <repo-url>
cd context-vault

# Create the database
createdb context_vault

# Install dependencies
npm install
cd client && npm install && cd ..

# Build the project
cd client && npm run build && cd ..
npm run build:server

# Start the web server
npm start
```

Set `DATABASE_URL` if your Postgres isn't at the default `postgresql://postgres:postgres@localhost:5432/context_vault`.

## Project Structure

```
/
├── src/              # Backend TypeScript source
│   ├── index.ts      # Express REST API server
│   ├── db.ts         # PostgreSQL database layer
│   ├── auth.ts       # Authentication (JWT, bcrypt, API keys)
│   ├── oauth.ts      # OAuth 2.0 authorization code flow
│   └── mcp.ts        # MCP stdio server for AI agents
├── client/           # Frontend React application
│   └── src/
│       ├── App.tsx       # Main dashboard component
│       ├── AuthPage.tsx  # Login/signup page
│       └── api.ts        # Typed API client
├── Dockerfile
└── docker-compose.yml
```

## Making Changes

### Backend

The backend is TypeScript compiled to Node.js ESM. After making changes:

```bash
npm run build:server
npm start
```

### Frontend

The frontend is a React + Vite app. During development you can use the Vite dev server:

```bash
cd client
npm run dev
```

To lint the frontend code:

```bash
cd client
npm run lint
```

For production, build the client before starting the server:

```bash
cd client && npm run build && cd ..
npm start
```

## Submitting Changes

1. Fork the repository and create a feature branch from `main`.
2. Make your changes and ensure the project builds without errors.
3. Run `npm run lint` inside `client/` to check frontend code quality.
4. Open a pull request with a clear description of what you changed and why.

## Coding Conventions

- TypeScript strict mode is enabled for both backend and frontend — all code must type-check cleanly.
- The backend uses raw SQL (no ORM); keep database logic in `src/db.ts`.
- Frontend components live in `client/src/`; avoid introducing external UI component libraries.
- Use Zod for runtime input validation in the backend.

## Docker

To run the full stack locally with Docker:

```bash
docker compose up
```

The web UI is available at http://localhost:3000 and Postgres on port 5432.
