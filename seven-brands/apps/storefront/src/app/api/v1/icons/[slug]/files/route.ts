import { iconSourceFiles, SOURCE_FORMATS, type SourceFormat } from "@sb/export/source";
import { loadStoredSound } from "@sb/audio";
import { authorizeApiDownload, getDb, getSounds, storedSoundIds } from "@sb/db";
import { apiError, apiStore, bearerLicense, ipHashFor, rateLimited } from "@/lib/dev-api";
import { storageFor } from "@/lib/store";
import { isOn, pausedMessage } from "@/lib/switches";

export const dynamic = "force-dynamic";

const STATUS = { invalid_license: 401, license_revoked: 403, not_found: 404, not_in_license: 403, rate_limited: 429 } as const;

/**
 * POST /api/v1/icons/:slug/files  { "format": "react" }   Authorization: Bearer MOOD-XXXX-XXXX-XXXX-XXXX
 * Returns the icon's source files for one format, once the license code is checked (same limits and log as downloads).
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const limited = rateLimited(req, "files", 30);
  if (limited) return limited;
  const store = await apiStore();
  if (store instanceof Response) return store;
  const { slug } = await params;
  if (!(await isOn("developer-api"))) return apiError(503, "paused", pausedMessage("developer-api"));
  const code = bearerLicense(req);
  if (!code) return apiError(401, "license_required", `Send your license code as "Authorization: Bearer <code>". Buy or claim icons at ${store.origin}.`);
  let body: { format?: string } = {};
  try {
    body = (await req.json()) as { format?: string };
  } catch {
    /* empty body: default format */
  }
  const format = (body.format ?? "react") as SourceFormat;
  if (!SOURCE_FORMATS.includes(format)) return apiError(400, "bad_format", `Format must be one of: ${SOURCE_FORMATS.join(", ")}.`);

  const auth = await authorizeApiDownload(getDb(), { brandId: store.brand.id, code, assetSlug: slug, ipHash: ipHashFor(req), userAgent: req.headers.get("user-agent") });
  if (!auth.ok) {
    const products = auth.products?.map((p) => ({ ...p, url: `${store.origin}/products/${p.slug}` }));
    return apiError(STATUS[auth.reason], auth.reason, auth.message, products ? { products } : {});
  }
  // Native formats carry a mixed sound loop, so recorded library sounds are loaded and mixed in.
  const stored: Record<string, Float32Array> = {};
  if (format === "react-native" || format === "flutter") {
    const ids = storedSoundIds(auth.definition);
    if (ids.length) {
      const storage = storageFor(store.origin);
      for (const snd of await getSounds(getDb(), ids)) {
        const bytes = await storage.get(snd.storageKey);
        if (bytes) stored[snd.id] = loadStoredSound(bytes);
      }
      if (ids.some((id) => !stored[id])) return apiError(503, "not_ready", "This icon's sound isn't available right now. Try again shortly.");
    }
  }
  const source = iconSourceFiles(auth.definition, format, stored);
  const licenseNotice = `${auth.definition.name} (${slug}) — ${store.brand.name}, ${auth.license.licenseType} license ${auth.license.code} (${auth.license.productTitle}). Verify: ${store.origin}/licenses/verify?code=${auth.license.code}`;
  return Response.json(
    {
      icon: { slug, name: auth.definition.name, version: auth.version },
      format,
      ...source,
      license: { ...auth.license, notice: licenseNotice, termsUrl: `${store.origin}/help/licenses` },
    },
    { headers: { "cache-control": "no-store" } },
  );
}

