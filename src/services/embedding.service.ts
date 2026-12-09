import { config, requireEnv } from "../config.js";
import { AppError } from "../errors/AppError.js";
import type { Passage } from "../types/index.js";

/**
 * Voyage embeddings. input_type matters: Voyage embeds questions ("query") and
 * passages ("document") slightly differently so that a question lands near its answer.
 * The same model must be used for both, or the numbers aren't comparable.
 */
export async function embed(texts: string[], inputType: "query" | "document"): Promise<Float32Array[]> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch("https://api.voyageai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${requireEnv("VOYAGE_API_KEY")}`,
      },
      body: JSON.stringify({ input: texts, model: config.EMBEDDING_MODEL, input_type: inputType }),
    });
    if (res.ok) {
      const json = (await res.json()) as { data: { index: number; embedding: number[] }[] };
      return json.data.sort((a, b) => a.index - b.index).map((d) => Float32Array.from(d.embedding));
    }
    // Rate limited or Voyage hiccup: wait and retry (new accounts have low rate limits).
    if ((res.status === 429 || res.status >= 500) && attempt < 6) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || Math.min(60_000, 2000 * 2 ** attempt);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new AppError(502, `Voyage embeddings failed: ${res.status} ${await res.text()}`);
  }
}

/**
 * What gets embedded for a passage: its document title and section give the chunk context
 * (a "Storage" chunk from the vaccine storage chapter). passages.text itself is never changed.
 */
export function embeddingText(p: Passage): string {
  return `${p.document.title}\n${p.section}\n\n${p.text}`;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
