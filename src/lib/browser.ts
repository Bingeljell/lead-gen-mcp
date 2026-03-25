export interface PagePayload {
  url: string;
  title: string;
  text: string;
  outboundLinks: string[];
}

export interface FetchResult {
  pages: PagePayload[];
  failures: Array<{ url: string; error: string }>;
}

function compactText(input: string, max = 6000): string {
  return input.replace(/\s+/g, " ").trim().slice(0, max);
}

export class Browser {
  private constructor(
    private readonly browser: any,
    private readonly ctx: any
  ) {}

  static async create(): Promise<Browser> {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ headless: true });
    const ctx = await browser.newContext({ userAgent: "LeadGenMCP/0.1" });
    return new Browser(browser, ctx);
  }

  async close(): Promise<void> {
    await this.ctx.close();
    await this.browser.close();
  }

  async fetchPages(urls: string[], concurrency = 2): Promise<FetchResult> {
    const queue = [...urls];
    const pages: PagePayload[] = [];
    const failures: Array<{ url: string; error: string }> = [];

    const worker = async (): Promise<void> => {
      const page = await this.ctx.newPage();
      try {
        while (queue.length > 0) {
          const url = queue.shift();
          if (!url) return;
          try {
            await page.goto(url, { timeout: 15000, waitUntil: "domcontentloaded" });
            const payload = await page.evaluate(() => {
              const title = document.title || "";
              const bodyText = document.body?.innerText ?? "";
              const links = Array.from(document.querySelectorAll("a[href]"))
                .map((a: any) => ({ text: (a.textContent || "").replace(/\s+/g, " ").trim(), href: a.getAttribute("href") || "" }))
                .filter((l) => l.href)
                .slice(0, 200);
              return { title, bodyText, links };
            }) as { title: string; bodyText: string; links: Array<{ text: string; href: string }> };

            const normalizedLinks = payload.links
              .map((l) => {
                try { return `${l.text} -> ${new URL(l.href, url).toString()}`; }
                catch { return ""; }
              })
              .filter(Boolean)
              .slice(0, 100);

            pages.push({
              url,
              title: compactText(payload.title, 180),
              text: compactText(payload.bodyText, 6000),
              outboundLinks: normalizedLinks,
            });
          } catch (err) {
            failures.push({ url, error: (err instanceof Error ? err.message : String(err)).slice(0, 200) });
          }
        }
      } finally {
        await page.close();
      }
    };

    const workerCount = Math.max(1, Math.min(concurrency, urls.length));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return { pages, failures };
  }
}
