import { Fragment, useMemo, useState } from 'react'
import { openLink } from '../lib/api'
import { blockText, formatText, keepPunctuation, leadBlocks, readingMinutes, siteName, type Block, type Part } from '../lib/longText'
import '../styles/texte.css'
import Icon from './Icon'
import { useUi } from './ui'

/**
 * Un texte de l'arbre, mis en forme pour être lu : paragraphes courts, listes, transcriptions à part, liens.
 * Le texte enregistré n'est pas modifié (src/lib/longText.ts).
 * `fold` : montrer d'abord environ ce nombre de caractères, puis « Lire la suite » et les parties à ouvrir.
 * Sans `fold`, tout est affiché (impression, texte lu face à l'image).
 */
export default function LongText({ text, fold, paper = false }: { text: string; fold?: number; paper?: boolean }) {
  const { intro, facts, sections } = useMemo(() => formatText(text), [text])
  const [more, setMore] = useState(false)
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set())

  const kept = fold === undefined ? intro.length : leadBlocks(intro, fold)
  const hidden = intro.slice(kept)
  const toCheck = /Lu par (?:Claude|l[’']IA), à vérifier \(lecture faite/.test(text)
  const allOpen = open.size === sections.length
  const toggle = (i: number, on: boolean) => {
    if (open.has(i) === on) return
    const next = new Set(open)
    if (on) next.add(i)
    else next.delete(i)
    setOpen(next)
  }

  return (
    <div className={paper ? 'longtext paper' : 'longtext'}>
      <Blocks blocks={more ? intro : intro.slice(0, kept)} paper={paper} />
      {hidden.length > 0 && (
        <button type="button" className="text longtext-more" aria-expanded={more} onClick={() => setMore(!more)}>
          <Icon name={more ? 'expand-less' : 'expand-more'} />
          {more ? 'Réduire' : `Lire la suite (${duration(hidden.reduce((n, b) => n + blockText(b).length, 0))})`}
        </button>
      )}
      <Blocks blocks={facts} paper={paper} />
      {sections.length > 0 &&
        (fold === undefined ? (
          sections.map((s, i) => (
            <Fragment key={i}>
              <p className="longtext-heading">{keepPunctuation(s.title)}</p>
              <Blocks blocks={s.blocks} paper={paper} />
            </Fragment>
          ))
        ) : (
          <>
            <div className="longtext-head">
              <span>{sections.length} parties à lire</span>
              <button type="button" className="text" onClick={() => setOpen(allOpen ? new Set() : new Set(sections.keys()))}>
                {allOpen ? 'Tout refermer' : 'Tout ouvrir'}
              </button>
            </div>
            <div className="longtext-sections">
              {sections.map((s, i) => (
                <details key={i} open={open.has(i)} onToggle={(e) => toggle(i, e.currentTarget.open)}>
                  <summary>
                    <Icon name="chevron-right" />
                    <span className="longtext-title">{keepPunctuation(s.title)}</span>
                    {readingMinutes(s.size) > 1 && <span className="longtext-time">{duration(s.size)}</span>}
                  </summary>
                  {open.has(i) && <Blocks blocks={s.blocks} paper={paper} />}
                </details>
              ))}
            </div>
          </>
        ))}
      {toCheck && <p className="longtext-note">« Lu par Claude, à vérifier » : lecture faite par une IA, pas encore relue par une personne.</p>}
    </div>
  )
}

const duration = (chars: number) => `${readingMinutes(chars)} min`

function Blocks({ blocks, paper }: { blocks: Block[]; paper: boolean }) {
  const out: React.ReactNode[] = []
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.type !== 'item') {
      out.push(<OneBlock key={i} block={b} paper={paper} />)
      continue
    }
    // les points qui se suivent forment une seule liste
    const from = i
    while (blocks[i + 1]?.type === 'item') i++
    out.push(
      <ul key={from}>
        {blocks.slice(from, i + 1).map((item, k) =>
          item.type === 'item' ? (
            <li key={k} className={item.mark ? 'marked' : undefined}>
              {item.mark && <span className="longtext-mark">{item.mark}</span>}
              <Blocks blocks={item.blocks} paper={paper} />
            </li>
          ) : null,
        )}
      </ul>,
    )
  }
  return out
}

function OneBlock({ block: b, paper }: { block: Exclude<Block, { type: 'item' }>; paper: boolean }) {
  if (b.type === 'heading') return <p className="longtext-heading">{keepPunctuation(b.text)}</p>
  if (b.type === 'quote')
    return (
      <figure>
        {b.label && <figcaption>{keepPunctuation(b.label)}</figcaption>}
        <blockquote>{keepPunctuation(b.text)}</blockquote>
      </figure>
    )
  return (
    <p className={b.meta ? 'longtext-meta' : undefined}>
      {b.parts.map((p, i) => (
        <OnePart key={i} part={p} paper={paper} />
      ))}
    </p>
  )
}

function OnePart({ part: p, paper }: { part: Part; paper: boolean }) {
  const { snackbar } = useUi()
  if (p.kind === 'strong') return <strong>{keepPunctuation(p.text)}</strong>
  // la parenthèse, toujours la même, est écrite une fois à la fin du texte
  if (p.kind === 'check') return <span className="longtext-check" title={p.text}>{p.text.replace(/ \(.*$/, '')}</span>
  if (p.kind === 'url' && !paper)
    return (
      <a
        href={p.text}
        title={p.text}
        onClick={(e) => {
          e.preventDefault()
          openLink(p.text).catch((err: Error) => snackbar(err.message))
        }}
        onAuxClick={(e) => e.preventDefault()}
      >
        {siteName(p.text)}
        <Icon name="open" size={16} />
      </a>
    )
  return p.kind === 'url' ? p.text : keepPunctuation(p.text)
}
