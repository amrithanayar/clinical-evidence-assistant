import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "../config.js";

type Fields = Record<string, unknown>;

function write(level: string, message: string, fields?: Fields) {
  const line = { time: new Date().toISOString(), level, message, ...fields };
  (level === "error" ? console.error : console.log)(JSON.stringify(line));
}

export const logger = {
  info: (message: string, fields?: Fields) => write("info", message, fields),
  error: (message: string, fields?: Fields) => write("error", message, fields),
};

/** Append one record per question (question, retrieved ids, model calls, outcome) to a JSONL audit log. */
export function audit(record: Fields) {
  mkdirSync(dirname(config.AUDIT_LOG_PATH), { recursive: true });
  appendFileSync(config.AUDIT_LOG_PATH, JSON.stringify({ time: new Date().toISOString(), ...record }) + "\n");
}
