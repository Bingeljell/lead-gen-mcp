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
- More profiles (e.g. `agency`, `law_firm`, `recruiter`)
- Configurable delay between extractions (currently hardcoded 1500ms)
- Dry-run mode: discover + score without triggering browser extraction
- `--env-file` flag to load a `.env` file at startup (avoids needing to pass env vars in every agent config)
