export { toNextJsHandler } from "better-auth/next-js";

/**
 * Wraps the auth POST handler with account lockout: a locked account gets 429 before the password is even checked,
 * and every email sign-in's outcome is recorded (success clears the count). `app` keeps store and admin separate.
 */
export async function withSignInLockout(app: string, req: Request, handle: (req: Request) => Promise<Response>): Promise<Response> {
  if (!new URL(req.url).pathname.endsWith("/sign-in/email")) return handle(req);
  const { getDb, lockedUntil, lockoutKey, LOCKOUT_MINUTES, recordSignIn } = await import("@sb/db");
  let email = "";
  try {
    email = String(((await req.clone().json()) as { email?: unknown }).email ?? "");
  } catch {
    return handle(req);
  }
  if (!email) return handle(req);
  const db = getDb();
  const key = lockoutKey(app, email);
  if (await lockedUntil(db, key)) {
    return Response.json(
      { code: "ACCOUNT_LOCKED", message: `Too many failed sign-ins. For your safety this account is locked for ${LOCKOUT_MINUTES} minutes.` },
      { status: 429, headers: { "retry-after": String(LOCKOUT_MINUTES * 60) } },
    );
  }
  const res = await handle(req);
  // 401 = wrong email or password; rate-limit (429) and validation errors aren't counted as guesses.
  if (res.status === 200 || res.status === 401) await recordSignIn(db, key, res.status === 200);
  return res;
}
