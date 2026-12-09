import type { AskResponse } from "../types.js";

/**
 * Pipeline: question -> scope check -> retrieve -> LLM (structured claims)
 *           -> verify quotes -> assemble answer or decline.
 */
export async function ask(question: string): Promise<AskResponse> {
  // TODO 1. scope check (personal/urgent medical query -> decline)
  // TODO 2. retrieve top-k passages (src/retrieval)
  // TODO 3. LLM returns { sufficient, claims: [{ text, passageId, quote }] }
  // TODO 4. verifyClaims() drops any claim whose quote isn't in its passage
  // TODO 5. no surviving claims -> decline; else build answer with [n] markers
  throw new Error(`Pipeline not implemented yet (question: ${question})`);
}
