import { useCallback } from 'react'
import { useUi } from '../components/ui'
import { deleteTree } from './api'
import type { Tree } from './types'

/**
 * Supprimer un arbre, avec la même confirmation partout (écran « Sauvegarde et partage »
 * de l'arbre et liste « Mes arbres ») : il faut recopier le nom de l'arbre.
 * Renvoie true si l'arbre a été supprimé.
 */
export function useDeleteTree() {
  const { confirm, snackbar } = useUi()
  return useCallback(
    async (tree: Pick<Tree, 'id' | 'name'>) => {
      const ok = await confirm({
        title: `Supprimer l’arbre « ${tree.name} » ?`,
        text: 'Toutes les personnes et tous les documents de cet arbre seront définitivement effacés de cet ordinateur. Pensez à faire une sauvegarde avant.',
        confirmLabel: 'Supprimer',
        danger: true,
        typeToConfirm: tree.name,
      })
      if (!ok) return false
      await deleteTree(tree.id)
      snackbar(`Arbre « ${tree.name} » supprimé.`)
      return true
    },
    [confirm, snackbar],
  )
}
