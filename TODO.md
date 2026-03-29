# TODO

Rough backlog for `@bingeljell/lead-gen-mcp`.

## High priority

### Replace Playwright with pinchtab
`src/lib/browser.ts` currently uses raw Playwright. Alfred uses [pinchtab](https://github.com/pinchtab/pinchtab) as the browser abstraction layer — migrate this package to match so the stack stays consistent.

### Multi-agent support
Right now only MCP-native agents (Claude Desktop, Cursor, Windsurf) can use this server out of the box.

**Option A — HTTP transport (still MCP)**
Add `--http` flag to run a `StreamableHTTPServerTransport` on a configurable port instead of stdio. Enables any agent that supports remote MCP endpoints, and makes team-shared deployments possible.

**Option B — Library exports (no protocol)**
Add `src/index.ts` re-exporting core functions (`search`, `Browser`, `dedupeAndRankCandidates`, `appendLeadsToCsv`) and add `"exports"` to `package.json`. Lets LangChain, CrewAI, AutoGen, Google ADK users import and wrap the logic directly — no MCP required.

Recommendation: do B first (tiny, zero breaking changes), then A when there's demand for hosted/shared deployment.

## Nice to have

- `lead_export` tool — take an array of leads and write/append to a named CSV without running the full pipeline
- Drop the profile enum constraint — make `profile` a free-text string so any vertical works without code changes. Named profiles stay as documented suggestions but aren't enforced. Pick this up if users report the tool feeling too narrow. (feedback: users won't naturally say "profile generic" — Claude should infer it)
- Configurable delay between extractions (currently hardcoded 1500ms)
- Dry-run mode: discover + score without triggering browser extraction
- `--env-file` flag to load a `.env` file at startup (avoids needing to pass env vars in every agent config)
- Get rid of the named ICPs and just let the agent and the LLM figure it out

## Data sources

### Google Maps / Google Business
Many SMBs list their email directly on their Google Business profile — often better coverage than their own website. Options:
- **SerpAPI / ValueSERP** — paid APIs that return Google Maps results as JSON including business details
- **Playwright scrape of maps.google.com** — fragile, ToS-questionable, but possible
- **Outscraper / Apify Google Maps scraper** — third-party services with clean APIs

Worth adding as a `lead_discover` provider alongside web search, especially for local/geo-targeted queries where Google Maps has density that general web search doesn't. Flag for v0.2.0 if there's user demand.
