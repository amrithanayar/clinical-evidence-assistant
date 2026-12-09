/**
 * An error with an HTTP status. Thrown anywhere; turned into a response by error.middleware.
 * Errors are never turned into "declined": that status means the sources don't cover the question.
 */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}
