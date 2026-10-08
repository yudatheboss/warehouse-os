/** A page in this app to go back to after adding a product, or nothing: never another site. */
export function safeReturn(v: unknown): string | undefined {
  const s = typeof v === "string" ? v : "";
  return /^\/[A-Za-z0-9/_-]*$/.test(s) && !s.startsWith("//") ? s : undefined;
}
