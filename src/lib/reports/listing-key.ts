/**
 * A listing name cleaned so that the same name always gives the same key:
 * "CHROME NESPRESSO  VERTUO NEXT (machine only)" and
 * "chrome nespresso vertuo next (machine only)" are one name.
 *
 * Lowercased, accents and characters the PDF lost (the "?" in "magn?fica")
 * turned into spaces, punctuation into spaces, spaces collapsed. A trailing
 * "..." from a cut-off name is removed first.
 */
export function listingKey(name: string): string {
  return name
    .replace(/\.\.\.$|…$/, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function words(s: string): Set<string> {
  return new Set(listingKey(s).split(" ").filter((w) => w.length > 1));
}
