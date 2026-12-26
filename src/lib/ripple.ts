/**
 * Onde d'appui (ripple) Material sur les boutons, liens-boutons et éléments `.ripple`.
 * Un seul écouteur délégué pour toute l'app (repris de Robliv) ; le style est dans m3.css.
 * Pas d'onde dans un dessin (arbre, lignées) : son animation y décalerait tout sous WebKitGTK, le voile d'appui suffit.
 */
const SELECTOR = 'button:not(:disabled), .button, .ripple'

export function installRipple(): void {
  addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return
      const host = (e.target as Element | null)?.closest<HTMLElement>(SELECTOR)
      if (!host || host.closest('.tree-inner')) return
      const rect = host.getBoundingClientRect()
      const size = Math.hypot(rect.width, rect.height) * 2
      const wave = document.createElement('span')
      wave.className = 'ripple-wave'
      wave.style.width = wave.style.height = `${size}px`
      wave.style.left = `${e.clientX - rect.left - size / 2}px`
      wave.style.top = `${e.clientY - rect.top - size / 2}px`
      host.appendChild(wave)
      const release = () => {
        wave.classList.add('out')
        setTimeout(() => wave.remove(), 300)
        removeEventListener('pointerup', release)
        removeEventListener('pointercancel', release)
      }
      addEventListener('pointerup', release)
      addEventListener('pointercancel', release)
    },
    { passive: true },
  )
}
