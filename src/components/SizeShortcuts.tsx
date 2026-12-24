import { useEffect } from 'react'
import { getTextSize, setTextSize, sizeFits, TEXT_SIZES } from '../lib/preferences'
import { useUi } from './ui'

/** Ctrl + « + » et Ctrl + « - » : taille d'affichage, partout sauf devant un dessin ou une image, où ils zooment dessus. */
export default function SizeShortcuts() {
  const { snackbar } = useUi()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('.tree-canvas')) return
      const step = e.key === '+' || e.key === '=' ? 1 : e.key === '-' ? -1 : 0
      if (!step) return
      e.preventDefault()
      const next = Math.min(TEXT_SIZES.length - 1, Math.max(0, getTextSize() + step))
      if (step > 0 && !sizeFits(next)) return
      setTextSize(next)
      snackbar(`Taille d’affichage : ${TEXT_SIZES[next].label}`)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [snackbar])
  return null
}
