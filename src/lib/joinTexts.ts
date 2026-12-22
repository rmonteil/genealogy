const flat = (s: string) => s.split(/\s+/).filter(Boolean).join(' ').toLowerCase()

/** `here` suivi des lignes de `other` qu'il n'a pas déjà (comme `join_texts` de src-tauri/src/doc_merge.rs). */
export function joinTexts(here: string, other: string): string {
  const known = flat(here)
  const missing = other.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() && !known.includes(flat(l)))
  if (!missing.length) return here
  return here.trim() ? `${here.trimEnd()}\n\n${missing.join('\n')}` : other.trim()
}
