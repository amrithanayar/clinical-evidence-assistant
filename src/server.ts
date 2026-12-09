import express, { type ErrorRequestHandler } from "express";
import { config } from "./config.js";
import { AppError } from "./errors/AppError.js";
import { askRouter } from "./routes/ask.route.js";
import { logger } from "./utils/logger.js";

export const app = express();

app.use(express.json({ limit: "10kb" }));
app.get("/health", (_req, res) => res.json({ ok: true }));
app.use(askRouter);

/**
 * Error handler: runs whenever a route throws. Turns errors into HTTP status codes.
 * Errors are never turned into "declined" - that status means the sources don't cover the question.
 */
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Request body is not valid JSON" });
  }
  logger.error("Unhandled error", { message: err?.message, stack: err?.stack });
  res.status(500).json({ error: "Internal server error" });
};
app.use(errorHandler); // must be registered last

app.listen(config.PORT, () => {
  logger.info(`POST http://localhost:${config.PORT}/ask`);
});
