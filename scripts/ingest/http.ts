import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const RAW_DIR = "data/raw";
const MAX_ATTEMPTS = 4;

/**
 * Fetch a URL, caching the response body under data/raw/<cacheKey>.
 * The cache means re-chunking never re-downloads, and a failed run resumes where it stopped.
 */
export async function fetchCached(url: string, cacheKey: string): Promise<Buffer> {
  const path = `${RAW_DIR}/${cacheKey}`;
  if (existsSync(path)) return readFileSync(path);

  const body = await fetchWithRetry(url);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return body;
}

export async function fetchCachedJson<T>(url: string, cacheKey: string): Promise<T> {
  return JSON.parse((await fetchCached(url, cacheKey)).toString("utf8")) as T;
}

/** Retries rate limits (429), server errors (5xx) and network failures with exponential backoff. */
async function fetchWithRetry(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "clinical-evidence-assistant (take-home exercise)" } });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= MAX_ATTEMPTS) throw new Error(`GET ${url} -> ${res.status}`);
    } catch (err) {
      if (attempt >= MAX_ATTEMPTS) throw err;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
  }
}

/** Run fn over items with at most `limit` in flight (be polite to gov.uk). */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}
