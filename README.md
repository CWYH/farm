# farmOnline

Web interface for remotely accessing [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI. Deploy an Agent on any machine with Claude Code installed, then use it from your browser — anywhere, on any device.

## Features

- **Remote Agent Access** — Connect to Claude Code running on remote machines via WebSocket
- **Multi-User Auth** — JWT authentication with optional TOTP two-factor and email verification
- **Organization & Teams** — Create organizations, share Agents with team members, control per-user directory access, token quotas, and instance limits
- **Real-Time Chat** — Stream Claude responses in the browser with full Markdown and code rendering
- **Workbench** — Browse and edit files, run terminal commands on the Agent machine directly from the browser
- **Role-Based Access** — Three roles: `admin` (full control), `pro` (workbench + agents), `user` (chat only)
- **Invitation System** — Register new users via invitation codes with configurable roles and expiration
- **Docker Ready** — Multi-stage Dockerfile and docker-compose for one-command deployment
- **i18n** — English and Chinese (Simplified) out of the box

## Architecture

```
Browser (Vue 3 SPA)
    |
    | HTTPS + WSS
    v
Server (Express + WebSocket)
    |
    | WSS
    v
Agent (Node.js worker on remote machine)
    |
    | spawns
    v
Claude Code CLI
```

| Module | Stack | Description |
|--------|-------|-------------|
| **server/** | Express, better-sqlite3, WebSocket (ws) | Auth, REST API, message routing, database |
| **agent/** | Node.js, WebSocket (ws) | Connects to server, spawns Claude CLI, file/terminal ops |
| **web/** | Vue 3 (Options API), Pinia, esbuild | Single-page app served by the server |

## Quick Start

### Prerequisites

- Node.js 20+
- npm 9+
- Claude Code CLI installed on the Agent machine (`npm install -g @anthropic-ai/claude-code`)

### 1. Install Dependencies

```bash
npm install
cd web && npm install && cd ..
```

### 2. Configure Server

```bash
cp server/.env.example server/.env
```

Edit `server/.env` — at minimum set:

```env
JWT_SECRET=<random-secret>
AGENT_SECRET=<shared-secret-for-agents>
```

### 3. Create a User

```bash
node server/create-user.js admin yourpassword admin@example.com admin
```

### 4. Build Frontend & Start Server

```bash
npm run build
npm run start:server:prod
```

Server runs at `http://localhost:3456`.

### 5. Configure & Start Agent

On the machine where Claude Code is installed:

```bash
cp agent/.env.example agent/.env
```

Edit `agent/.env`:

```env
SERVER_URL=wss://your-server-address:3456
AGENT_NAME=MyPC
AGENT_SECRET=<same-shared-secret>
WORK_DIR=/path/to/projects
```

```bash
npm run start:agent
```

The Agent connects to the server and appears in the browser.

## Docker Deployment

### Build

```bash
docker build -t farm-online:latest .
```

### Run with docker-compose

```bash
cp server/.env.example .env
# Edit .env with your settings
docker compose up -d
```

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3456` | Server listen port |
| `JWT_SECRET` | — | **Required.** Secret for signing JWT tokens |
| `AGENT_SECRET` | — | **Required.** Shared secret for Agent authentication |
| `SKIP_AUTH` | `false` | Set `true` to bypass login (dev only) |
| `TOTP_ENABLED` | `true` | Enable TOTP two-factor authentication |
| `SMTP_HOST` | — | SMTP server for email verification (optional) |
| `SMTP_PORT` | `587` | SMTP port |
| `SMTP_USER` | — | SMTP username |
| `SMTP_PASS` | — | SMTP password |

See `server/.env.example` for the full list.

## Organization (Team Features)

Organizations let you share Agents with a team while keeping control:

1. **Create an Organization** — Any user can create one and becomes the owner
2. **Add Members** — Invite by username, assign `admin` or `member` role
3. **Share Agents** — Generate an org-specific Agent secret; any Agent connecting with that secret is shared with the org
4. **Directory Isolation** — Restrict each member to specific directories on the Agent machine
5. **Token Quotas** — Set monthly token limits per member
6. **Instance Limits** — Cap the number of concurrent sessions per member

Manage all of this from **Settings > Organization** in the web UI.

## Development

### Local Dev (Hot Reload)

```bash
# Terminal 1 — Server with auto-restart
npm run dev:server

# Terminal 2 — Agent with auto-restart
npm run dev:agent

# Frontend is served from source by the dev server (no build needed)
```

### Run Tests

```bash
# Unit tests
npm test

# Watch mode
npm run test:watch

# E2E tests (requires Playwright)
npm run test:e2e
```

### Project Structure

```
farm-online/
├── server/           # Express server + WebSocket + SQLite
│   ├── auth/         # Login, register, TOTP, JWT
│   ├── db/           # Database schema, migrations, data access
│   ├── handlers/     # WebSocket message handlers
│   └── routes/       # REST API routes
├── agent/            # Remote Agent worker
│   ├── workbench/    # File ops, terminal, browser tools
│   └── claude.js     # Claude CLI integration
├── web/              # Vue 3 SPA frontend
│   ├── components/   # UI components
│   ├── stores/       # Pinia state management
│   ├── styles/       # CSS
│   └── i18n/         # Translations
├── test/             # Vitest unit & integration tests
├── e2e/              # Playwright end-to-end tests
├── Dockerfile        # Multi-stage production build
└── docker-compose.yml
```

## License

[MIT](LICENSE)
