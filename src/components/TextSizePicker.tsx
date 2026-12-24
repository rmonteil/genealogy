import { useEffect, useState } from 'react'
import { getTextSize, onTextSizeChange, setTextSize, sizeFits, TEXT_SIZES } from '../lib/preferences'

/** Choix de la taille d'affichage : chaque bouton montre la taille qu'il donne, tout l'écran suit aussitôt. */
export default function TextSizePicker() {
  const [size, setSize] = useState(getTextSize)
  useEffect(() => onTextSizeChange(() => setSize(getTextSize())), [])
  return (
    <div className="size-picker" role="radiogroup" aria-label="Taille d’affichage">
      {TEXT_SIZES.map((s, i) => (sizeFits(i) || size === i) && (
        <button key={s.px} role="radio" aria-checked={size === i} className={size === i ? 'on' : ''} onClick={() => setTextSize(i)}>
          <span className="size-sample" style={{ fontSize: s.px }} aria-hidden>
            Aa
          </span>
          <span>{s.label}</span>
        </button>
      ))}
    </div>
  )
}
