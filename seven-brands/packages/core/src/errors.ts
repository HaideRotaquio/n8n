export class AppError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found") {
    super(message, "not_found", 404);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to do this") {
    super(message, "forbidden", 403);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Sign in required") {
    super(message, "unauthorized", 401);
  }
}

export class ValidationError extends AppError {
  constructor(
    message: string,
    readonly issues: unknown[] = [],
  ) {
    super(message, "validation_error", 400);
  }
}

/**
 * A log-safe summary of an unexpected error: its name, its message with email addresses, bearer tokens, API keys and
 * connection-string passwords masked, and the first few stack lines. Use it instead of logging a raw error object,
 * which can carry request data, headers or database parameters.
 */
export function redactError(err: unknown): { name: string; message: string; stack?: string } {
  const e = err instanceof Error ? err : new Error(String(err));
  return { name: e.name, message: redactText(e.message), stack: e.stack ? redactText(e.stack.split("\n").slice(1, 6).join("\n")) : undefined };
}

export function redactText(s: string): string {
  return s
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/(bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[token]")
    .replace(/\b(sk|pk|rk|whsec|pdl|key|tok)[-_][A-Za-z0-9_-]{12,}/gi, "[secret]")
    .replace(/(:\/\/[^:/\s]+:)[^@\s]+@/g, "$1[password]@");
}
