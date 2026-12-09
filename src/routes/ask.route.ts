import { Router } from "express";
import { z } from "zod";
import { AppError } from "../errors/AppError.js";
import { askService } from "../services/ask.service.js";

export const askRouter = Router();

// The shape POST /ask accepts. Zod checks incoming data matches it at runtime.
const AskRequest = z.object({
  question: z.string().trim().min(3).max(1000),
});

askRouter.post("/ask", async (req, res) => {
  const parsed = AskRequest.safeParse(req.body);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");
    throw new AppError(400, detail);
  }
  res.json(await askService(parsed.data.question));
});
