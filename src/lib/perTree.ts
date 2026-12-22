/**
 * Garde le résultat d'un calcul long tant que l'arbre n'a pas changé : `data` et `index` sont remplacés
 * en entier à chaque modification, donc une nouvelle version de l'arbre refait toujours le calcul.
 * Sert aux écrans qu'on quitte et qu'on rouvre (React oublie leurs `useMemo` entre-temps).
 */
export function perTree<T extends object, R>(compute: (tree: T) => R): (tree: T) => R {
  const done = new WeakMap<T, { result: R }>()
  return (tree) => {
    let hit = done.get(tree)
    if (!hit) done.set(tree, (hit = { result: compute(tree) }))
    return hit.result
  }
}
