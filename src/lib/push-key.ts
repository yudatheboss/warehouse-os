import { createHash, timingSafeEqual } from "crypto";

/**
 * The seller's software (Live Commerce Sales Analytics) calls /api/push/* with
 * `Authorization: Bearer <SELLER_PUSH_KEY>`. No key set means the push routes
 * are off. The key is compared by hash so its length does not leak.
 */
export function pushKeyProblem(req: Request): string | null {
  const expected = process.env.SELLER_PUSH_KEY ?? "";
  if (expected.length < 32) return "Pushing reports is not set up on Warehouse OS.";
  const sent = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = createHash("sha256").update(sent).digest();
  const b = createHash("sha256").update(expected).digest();
  return sent && timingSafeEqual(a, b) ? null : "Wrong or missing key.";
}
