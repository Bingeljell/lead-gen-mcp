# Release Notes

## v0.1.0 — 2026-03-27

Initial public release.

### Tools
- **`lead_discover`** — search for company candidates and rank them by ICP fit (no browser required)
- **`lead_extract`** — deep-extract a single company's name, emails, industry, and size via headless browser + LLM
- **`lead_generate`** — full pipeline: search → rank → extract → filter → save to CSV

### Search providers
- SearXNG (self-hosted) — recommended for production
- Brave Search API — simple API key setup
- DuckDuckGo — zero-config fallback, no key required (lower quality)
- Automatic fallback chain: SearXNG → Brave → DuckDuckGo

### ICP profiles
- `generic`, `msp`, `si`, `event_planner`

### Known limitations
- Browser automation uses raw Playwright (Chromium). Pinchtab support planned.
- HTTP transport not yet implemented — stdio only (works with Claude Desktop, Cursor, Windsurf, OpenAI Agents SDK)
- Library exports not yet available — importable functions coming in v0.2.0

### What's next (v0.2.0)
- Library exports so any framework can import the core functions directly
- HTTP transport mode for shared/hosted deployments
- Pinchtab browser support
- More ICP profiles
