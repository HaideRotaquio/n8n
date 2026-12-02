import { toNextJsHandler, withSignInLockout } from "@sb/auth/next";
import { getStore, authFor } from "@/lib/store";
import { isOn, pausedMessage } from "@/lib/switches";

async function handler(req: Request, method: "GET" | "POST") {
  const store = await getStore();
  if (!store) return new Response("Not found", { status: 404 });
  // Kill switch: new accounts can be paused; signing in keeps working.
  if (method === "POST" && new URL(req.url).pathname.includes("/sign-up") && !(await isOn("signups"))) {
    return Response.json({ code: "SIGNUPS_PAUSED", message: pausedMessage("signups") }, { status: 403 });
  }
  const run = (r: Request) => toNextJsHandler(authFor(store.origin))[method](r);
  return method === "POST" ? withSignInLockout(`store:${store.brand.slug}`, req, run) : run(req);
}
export const GET = (req: Request) => handler(req, "GET");
export const POST = (req: Request) => handler(req, "POST");
