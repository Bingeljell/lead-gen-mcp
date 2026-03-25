# @bingeljell/lead-gen-mcp

MCP server for AI-assisted B2B lead generation. Discover, extract, score, and export company leads — from any MCP-compatible agent (Claude Desktop, Cursor, Windsurf, etc.).

## Tools

| Tool | What it does |
|------|-------------|
| `lead_discover` | Search for companies matching a query and rank them by ICP fit. No browser required. |
| `lead_extract` | Deep-extract a single company's name, emails, industry, and size from a URL via headless browser. |
| `lead_generate` | Full pipeline: search → rank → extract → filter → save to CSV. |

## Requirements

- Node.js ≥ 20
- At least one **search provider** (SearXNG or Brave)
- At least one **LLM key** (Anthropic or OpenAI) — optional but improves extraction quality

## Setup

### 1. Install and build

```bash
npm install
npx playwright install chromium   # one-time browser download
npm run build
```

### 2. Configure environment

Copy `.env.example` to `.env` and fill in your keys:

```bash
# Search — set at least one
SEARXNG_BASE_URL=http://localhost:8888   # self-hosted SearXNG
BRAVE_SEARCH_API_KEY=                    # https://api.search.brave.com

# LLM — optional, improves extraction accuracy
ANTHROPIC_API_KEY=
OPENAI_API_KEY=

# Output directory for CSVs and ledger files
LEAD_GEN_OUTPUT_DIR=./leads
```

### 3. Add to Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "lead-gen": {
      "command": "npx",
      "args": ["-y", "@bingeljell/lead-gen-mcp"],
      "env": {
        "SEARXNG_BASE_URL": "http://localhost:8888",
        "ANTHROPIC_API_KEY": "sk-ant-...",
        "LEAD_GEN_OUTPUT_DIR": "/Users/you/leads"
      }
    }
  }
}
```

Restart Claude Desktop. The three lead-gen tools will appear automatically.

### Run locally (without publishing)

```bash
node dist/server.js
```

Or point Claude Desktop at the local build:

```json
{
  "mcpServers": {
    "lead-gen": {
      "command": "node",
      "args": ["/absolute/path/to/lead-gen-mcp/dist/server.js"],
      "env": { ... }
    }
  }
}
```

## Profiles

The `profile` parameter tunes candidate ranking for different buyer types:

| Profile | Target |
|---------|--------|
| `generic` | Any business |
| `msp` | Managed service providers (IT/cybersecurity) |
| `si` | Systems integrators / Microsoft partners |
| `event_planner` | Event planning / wedding businesses |

## Example prompts

> "Find 10 MSPs in Austin, Texas and save their contact emails."

> "Search for small systems integrators in the UK and export to msp_uk.csv."

> "Discover event planning companies in Chicago — profile: event_planner, max 5 leads."

## License

MIT
