export type ActressAliasGroups = Record<string, string[]>;

export function normalizeActressNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").normalize("NFKC").toLowerCase();
}

/**
 * Split a cast name such as "Remi Sasaki (Ren Mukai)" or
 * "一ノ瀬アメリ（美空あやか、栗栖エリカ）" into its primary name and the
 * alternative names in parentheses. The raw name is kept by callers too.
 */
export function parseActressNameVariants(rawName: string): { primary: string; aliases: string[] } {
  const name = rawName.trim().replace(/\s+/g, " ");
  const match = name.normalize("NFKC").match(/^(.+?)\s*\(([^()]+)\)$/);
  if (!match) return { primary: name, aliases: [] };
  const primary = match[1].trim();
  if (!primary) return { primary: name, aliases: [] };
  const aliases = match[2]
    .split(/[,、/]/)
    .map((value) => value.trim())
    .filter(Boolean);
  return { primary, aliases };
}

/**
 * Build a lookup from every known spelling of an actress to its display name.
 * `groups` is canonical name → alias names (stored in the library database).
 * Names that share the same dedicated photo URL are treated as aliases too.
 */
export function buildActressAliasIndex(
  groups: ActressAliasGroups | undefined,
  photoMap?: Record<string, string>
): Map<string, string> {
  const index = new Map<string, string>();
  const link = (variant: string, canonical: string) => {
    const key = normalizeActressNameKey(variant);
    if (key && !index.has(key)) index.set(key, canonical);
  };

  for (const [canonicalRaw, aliases] of Object.entries(groups ?? {})) {
    const canonical = canonicalRaw.trim().replace(/\s+/g, " ");
    if (!canonical) continue;
    link(canonical, canonical);
    for (const alias of Array.isArray(aliases) ? aliases : []) {
      if (typeof alias === "string" && alias.trim()) link(alias, canonical);
    }
  }

  // Two names pointing at the same remote photo are the same person. Local
  // user-picked files are skipped so two unrelated profiles never merge by
  // accident.
  const byUrl = new Map<string, string[]>();
  for (const [name, url] of Object.entries(photoMap ?? {})) {
    const cleaned = name.trim().replace(/\s+/g, " ");
    if (!cleaned || !url || !/^https?:\/\//i.test(url)) continue;
    const list = byUrl.get(url);
    if (list) list.push(cleaned);
    else byUrl.set(url, [cleaned]);
  }
  const cjk = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
  for (const names of byUrl.values()) {
    if (names.length < 2) continue;
    const existing = names
      .map((name) => index.get(normalizeActressNameKey(name)))
      .find(Boolean);
    const canonical =
      existing ??
      [...names].sort((a, b) => {
        const aCjk = cjk.test(a) ? 1 : 0;
        const bCjk = cjk.test(b) ? 1 : 0;
        return aCjk - bCjk || a.localeCompare(b);
      })[0];
    for (const name of names) link(name, canonical);
  }

  return index;
}
