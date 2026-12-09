// Step 2 of /ask: Claude answers ONLY from the retrieved passages, as claims that each carry
// a passage reference and an exact quote (checked afterwards in verification.service.ts).
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { config } from "../config.js";
import { AppError } from "../errors/AppError.js";
import type { Layer, ScoredPassage } from "../types/index.js";

/** The shape Claude must reply in (structured output: the API guarantees valid JSON of this shape). */
const Reply = z.object({
  status: z.enum(["answer", "decline"]),
  // decline only: 1-2 sentences on why (what the sources do and don't cover)
  decline_reason: z.string(),
  // answer only: each claim is one statement, backed by one or more exact quotes
  claims: z.array(
    z.object({
      text: z.string(),
      support: z.array(
        z.object({
          passage: z.string(), // the passage label we gave it, e.g. "P3"
          quote: z.string(),
        }),
      ),
    }),
  ),
  // answer only: the part of the question the sources don't cover ("" if everything is covered)
  not_covered: z.string(),
});

export interface Support {
  passageId: string; // the real passage id, e.g. "dsu:head-lice...#0" ("" if Claude cited an unknown label)
  quote: string;
}

export interface Claim {
  text: string;
  support: Support[]; // every quote is checked; together they must back the whole claim
}

export type GenerationResult =
  | { status: "answer"; claims: Claim[]; notCovered: string }
  | { status: "decline"; reason: string };

const LAYER_NAMES: Record<Layer, string> = {
  national_reference: "Green Book (national reference guidance)",
  national_safety: "MHRA Drug Safety Update (national safety advice)",
  practice: "Quillbrook Medical Practice protocol (local practice rule)",
};

const SYSTEM = `You answer questions from GP practice staff using ONLY the source passages provided.
Every statement you make must be backed by an exact quote from one passage. Never use outside knowledge.

Reply with:
- status "answer" and a list of claims, OR status "decline" with a short decline_reason.

Claims:
- Each claim is one clear statement in your own words, with "support": one or more quotes, each with the
  label of the passage it comes from. Copy each quote EXACTLY: same words, same order, no "..." or changes.
- Together the quotes must support EVERYTHING the claim says: every fact, number, list item, condition and
  date. If a claim combines several points, give a quote for each. Never add detail that isn't quoted.
- Be brief: at most 3 claims, each ONE sentence of under about 25 words. Start with the direct answer,
  then only what the reader needs to act. Leave out background, case counts, history and reminders unless
  the question asks for them; the citations link to the full article for anything else.
- Answer only what was asked. Don't add related advice the question didn't ask about.
- Say where each point comes from in the claim text when it matters, e.g. "MHRA advised in January 2024
  that...", "Quillbrook's local protocol requires...". Never present a local practice rule as national
  guidance, or national guidance as the practice's rule.
- Dates: when several Drug Safety Updates cover the same medicine, give their dates and make clear which is
  the most recent. Never present older advice as the latest. If a passage has a "Newer advice" note, say
  that newer advice was published.
- If the sources answer only part of the question, answer that part and put the part they don't cover in
  not_covered (one sentence, e.g. "The sources do not give dosing information."). Otherwise not_covered is "".

Decline (status "decline") when:
- the passages do not answer the question (do not stretch loosely related passages to fit), or
- the question asks for a decision about an individual patient, or is an emergency, or is not about
  clinical guidance.
decline_reason: one or two sentences saying what the sources do or don't cover. Describe the sources only:
no medical advice, and don't mention treatments or doses.
When declining, claims is [] and not_covered is "".`;

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from .env (or an `ant auth login` sign-in)

export async function generateClaims(question: string, passages: ScoredPassage[]): Promise<GenerationResult> {
  // Short labels (P1, P2...) are easier for the model to copy correctly than long passage ids.
  const labels = new Map(passages.map((p, i) => [`P${i + 1}`, p.passage.id]));

  const response = await client.messages.parse({
    model: config.ANSWER_MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: "user", content: `${formatPassages(passages)}\n\n<question>${question}</question>` }],
    output_config: { format: zodOutputFormat(Reply) },
  });

  if (response.stop_reason === "refusal") {
    return { status: "decline", reason: "This question could not be answered from the guidance sources." };
  }
  const reply = response.parsed_output;
  if (!reply || response.stop_reason === "max_tokens") {
    throw new AppError(502, `Answer generation returned no usable output (stop_reason: ${response.stop_reason})`);
  }

  if (reply.status === "decline") return { status: "decline", reason: reply.decline_reason };
  return {
    status: "answer",
    claims: reply.claims.map((c) => ({
      text: c.text,
      support: c.support.map((s) => ({ passageId: labels.get(s.passage.trim()) ?? "", quote: s.quote })),
    })),
    notCovered: reply.not_covered,
  };
}

/** Each passage with everything the model needs to cite it, date it and label its layer. */
function formatPassages(passages: ScoredPassage[]): string {
  return passages
    .map(({ passage: p }, i) => {
      const d = p.document;
      const lines = [
        `<passage label="P${i + 1}">`,
        `Source: ${LAYER_NAMES[d.layer]}`,
        `Title: ${d.title}`,
        `Section: ${p.section}`,
        d.effectiveFrom ? `Date: ${d.effectiveFrom}` : null,
        d.newerAdviceNote ? `Newer advice: ${d.newerAdviceNote}` : null,
        `Text:\n${p.text}`,
        `</passage>`,
      ];
      return lines.filter((l) => l !== null).join("\n");
    })
    .join("\n\n");
}
