import "dotenv/config";
import { z } from "zod";

const Env = z.object({
  ANTHROPIC_API_KEY: z.string().min(1, "ANTHROPIC_API_KEY is required"),
  ANSWER_MODEL: z.string().default("claude-sonnet-5-5"),
  EMBEDDINGS_API_KEY: z.string().optional(),
  PORT: z.coerce.number().default(3000),
});

export const config = Env.parse(process.env);
