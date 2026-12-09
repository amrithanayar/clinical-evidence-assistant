import "dotenv/config";
import { z } from "zod";
import { AppError } from "./errors/AppError.js";

const Env = z.object({
  ANTHROPIC_API_KEY: z.string().optional(),
  ANSWER_MODEL: z.string().default("claude-opus-5-5"),
  VOYAGE_API_KEY: z.string().optional(),
  EMBEDDING_MODEL: z.string().default("voyage-3.5"),
  DB_PATH: z.string().default("data/corpus.db"),
  AUDIT_LOG_PATH: z.string().default("logs/audit.jsonl"),
  PORT: z.coerce.number().default(3000),
});

export const config = Env.parse(process.env);

/** Read a key only where it's needed, so e.g. ingestion can run without the LLM key. */
export function requireEnv(name: "ANTHROPIC_API_KEY" | "VOYAGE_API_KEY"): string {
  const value = config[name];
  if (!value) throw new AppError(500, `${name} is not set`);
  return value;
}
