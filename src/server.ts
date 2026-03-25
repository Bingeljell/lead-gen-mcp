#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import path from "node:path";
import { z } from "zod";
import { LeadProfileSchema } from "./lib/leadProfiles.js";
import { search } from "./lib/search.js";
import { dedupeAndRankCandidates, normalizeDomain } from "./lib/leadScoring.js";
import { Browser } from "./lib/browser.js";
import { generateText, extractJson } from "./lib/llm.js";
import {
  readExistingLeadDomains,
  appendLeadsToCsv,
  appendExperimentLedger,
  type PersistedLeadLike,
} from "./lib/leadPersistence.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

function outputDir(): string {
  return process.env.LEAD_GEN_OUTPUT_DIR ?? "./leads";
}

function ok(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function err(message: string) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }],
    isError: true,
  };
}

// ── Tool: lead_discover ───────────────────────────────────────────────────────

const DiscoverSchema = z.object({
  query: z.string().describe("Natural language search query (e.g. 'Small MSPs in Austin TX')"),
  profile: LeadProfileSchema.default("generic").describe("ICP profile for ranking"),
  country: z.string().default("us").describe("Target country code for geo boosting"),
  maxResults: z.number().int().min(1).max(50).default(20).describe("Max candidates to return"),
  vertical: z.string().optional().describe("Vertical name to skip already-known domains (e.g. 'msp_tx')"),
});

async function toolLeadDiscover(raw: unknown) {
  const input = DiscoverSchema.parse(raw);
  const results = await search(input.query, input.maxResults * 3);

  let existingDomains = new Set<string>();
  if (input.vertical) {
    const csvPath = path.join(outputDir(), `leads_${input.vertical}.csv`);
    existingDomains = await readExistingLeadDomains(csvPath);
  }

  const candidates = dedupeAndRankCandidates(results, existingDomains, input.profile, input.country);
  return ok({
    candidateCount: candidates.length,
    candidates: candidates.slice(0, input.maxResults).map((c) => ({
      domain: c.normalizedDomain,
      url: c.homepageUrl,
      score: c.score,
      reasons: c.reasons,
    })),
  });
}

// ── Tool: lead_extract ────────────────────────────────────────────────────────

const ExtractSchema = z.object({
  url: z.string().url("Must be a valid URL"),
  deep: z.boolean().default(true).describe("Follow Contact/About links if no email found on homepage"),
});

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

async function toolLeadExtract(raw: unknown) {
  const input = ExtractSchema.parse(raw);
  const browser = await Browser.create();
  try {
    const { pages, failures } = await browser.fetchPages([input.url], 1);
    if (pages.length === 0) {
      return err(failures[0]?.error ?? "Failed to fetch page");
    }

    const homepage = pages[0];
    let combinedContent = `URL: ${input.url}\nTitle: ${homepage.title}\nContent: ${homepage.text}\n`;

    if (input.deep && !combinedContent.match(EMAIL_RE)) {
      const contactLinks = homepage.outboundLinks
        .map((l) => { const [, href] = l.split(" -> "); return { text: l.toLowerCase(), href }; })
        .filter((l) => l.text.includes("contact") || l.text.includes("about") || l.text.includes("team"))
        .slice(0, 2)
        .map((l) => l.href)
        .filter(Boolean);

      if (contactLinks.length > 0) {
        const { pages: subpages } = await browser.fetchPages(contactLinks, 2);
        for (const sp of subpages) {
          combinedContent += `\n--- ${sp.url} ---\n${sp.text}\n`;
        }
      }
    }

    type Extracted = {
      companyName: string;
      contactName?: string;
      emails: string[];
      industry?: string;
      companySize?: string;
      description?: string;
    };

    const extracted = await extractJson<Extracted>(
      [{ role: "user", content: `Extract from:\n\n${combinedContent.slice(0, 15000)}` }],
      `You are a lead researcher. Extract: companyName, contactName (optional), emails (array),
industry (optional), companySize (e.g. 1-10, 11-50, 51-200, 500+, optional), description (optional).
Return ONLY valid JSON with those keys. Prefer business/contact emails over technical ones.`
    );

    if (extracted) {
      return ok({ ...extracted, sourceUrl: input.url });
    }

    // LLM unavailable or failed — regex fallback
    const emails = [...new Set(combinedContent.match(EMAIL_RE) ?? [])];
    return ok({ companyName: homepage.title, emails, sourceUrl: input.url, warning: "LLM unavailable; regex fallback used" });
  } finally {
    await browser.close();
  }
}

// ── Tool: lead_generate ───────────────────────────────────────────────────────

const GenerateSchema = z.object({
  query: z.string().describe("Natural language search query for companies"),
  vertical: z.string().describe("Vertical identifier used for CSV file naming (e.g. 'msp_tx')"),
  maxLeads: z.number().int().min(1).max(30).default(10).describe("Target number of leads to find"),
  profile: LeadProfileSchema.default("generic"),
  country: z.string().default("us"),
  filters: z.string().optional().describe("Natural language filter applied per lead (e.g. 'less than 50 employees')"),
});

async function toolLeadGenerate(raw: unknown) {
  const input = GenerateSchema.parse(raw);
  const dir = outputDir();
  const csvPath = path.join(dir, `leads_${input.vertical}.csv`);
  const ledgerPath = path.join(dir, `lead_experiment_${input.vertical}.json`);

  const existingDomains = await readExistingLeadDomains(csvPath);
  const results = await search(input.query, input.maxLeads * 3);
  const candidates = dedupeAndRankCandidates(results, existingDomains, input.profile, input.country);
  const urls = candidates.slice(0, input.maxLeads * 2).map((c) => c.homepageUrl);

  const newLeads: PersistedLeadLike[] = [];
  const seenDomains = new Set<string>();

  const browser = await Browser.create();
  try {
    for (const url of urls) {
      if (newLeads.length >= input.maxLeads) break;

      const domain = normalizeDomain(url);
      if (!domain || seenDomains.has(domain)) continue;
      seenDomains.add(domain);

      try {
        await new Promise((r) => setTimeout(r, 1500));

        const rawExtract = await toolLeadExtract({ url, deep: true });
        const text = rawExtract.content[0]?.text;
        if (!text) continue;
        const lead = JSON.parse(text) as { emails?: string[]; companyName?: string; [k: string]: unknown };

        if (!lead.emails || lead.emails.length === 0) continue;

        // Optional NL filter
        if (input.filters) {
          const verdict = await generateText(
            [{ role: "user", content: `Company: ${lead.companyName}\nIndustry: ${lead.industry}\nSize: ${lead.companySize}\nDescription: ${lead.description}` }],
            `Does this company match: "${input.filters}"? Answer ONLY YES or NO.`
          );
          if (verdict && verdict.trim().toUpperCase().startsWith("NO")) continue;
        }

        const rankMeta = candidates.find((c) => c.homepageUrl === url);
        const persisted: PersistedLeadLike = {
          companyName: lead.companyName as string,
          contactName: lead.contactName as string | undefined,
          emails: lead.emails as string[],
          sourceUrl: url,
          companySize: lead.companySize as string | undefined,
          industry: lead.industry as string | undefined,
          description: lead.description as string | undefined,
          normalizedDomain: domain,
          discoveryProfile: input.profile,
          discoveryCountry: input.country,
          discoveryScore: rankMeta?.score,
          discoveryReasons: rankMeta?.reasons,
        };
        newLeads.push(persisted);
      } catch {
        // skip individual failures
      }
    }
  } finally {
    await browser.close();
  }

  if (newLeads.length > 0) {
    await appendLeadsToCsv(csvPath, newLeads);
    await appendExperimentLedger(ledgerPath, newLeads);
  }

  return ok({
    leadsFound: newLeads.length,
    totalLeadsInCsv: existingDomains.size + newLeads.length,
    csvPath,
    leads: newLeads.map((l) => ({ name: l.companyName, email: l.emails?.[0], url: l.sourceUrl })),
  });
}

// ── MCP Server ────────────────────────────────────────────────────────────────

const TOOLS: Tool[] = [
  {
    name: "lead_discover",
    description: "Search for company candidates matching a query and rank them by ICP fit. Returns scored URLs ready for extraction — no browser required.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        profile: { type: "string", enum: ["generic", "msp", "si", "event_planner"], default: "generic" },
        country: { type: "string", default: "us" },
        maxResults: { type: "number", default: 20 },
        vertical: { type: "string", description: "Optional — skip domains already saved to this vertical's CSV" },
      },
      required: ["query"],
    },
  },
  {
    name: "lead_extract",
    description: "Deep-extract company info (name, emails, industry, size) from a single URL using a headless browser and optional LLM parsing.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string" },
        deep: { type: "boolean", default: true },
      },
      required: ["url"],
    },
  },
  {
    name: "lead_generate",
    description: "Full pipeline: search → rank → extract → filter → save to CSV. Returns a list of discovered leads with emails.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        vertical: { type: "string" },
        maxLeads: { type: "number", default: 10 },
        profile: { type: "string", enum: ["generic", "msp", "si", "event_planner"], default: "generic" },
        country: { type: "string", default: "us" },
        filters: { type: "string" },
      },
      required: ["query", "vertical"],
    },
  },
];

const server = new Server(
  { name: "lead-gen-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;
  try {
    switch (name) {
      case "lead_discover": return toolLeadDiscover(args);
      case "lead_extract":  return toolLeadExtract(args);
      case "lead_generate": return toolLeadGenerate(args);
      default: return err(`Unknown tool: ${name}`);
    }
  } catch (e) {
    return err(e instanceof Error ? e.message : String(e));
  }
});

const transport = new StdioServerTransport();
await server.connect(transport);
