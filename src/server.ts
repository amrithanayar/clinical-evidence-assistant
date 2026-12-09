import express from "express";
import { z } from "zod";
import { config } from "./config.js";
import { ask } from "./answer/index.js";

const app = express();
app.use(express.json({ limit: "10kb" }));

const AskRequest = z.object({ question: z.string().trim().min(3).max(1000) });

app.post("/ask", async (req, res) => {
  const parsed = AskRequest.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "Body must be { question: string } (3-1000 chars)" });
  }
  try {
    res.json(await ask(parsed.data.question));
  } catch (err) {
    // Failures are errors, never declines (per the API contract).
    console.error(err);
    res.status(502).json({ error: "Failed to answer question" });
  }
});

app.get("/health", (_req, res) => res.json({ ok: true }));

app.listen(config.PORT, () => {
  console.log(`POST http://localhost:${config.PORT}/ask`);
});
