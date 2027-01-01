import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import Packs from './Packs'

it('garde toutes les lignes, dans l’ordre, et chacune dans son paquet pendant une recherche', () => {
  const items = Array.from({ length: 45 }, (_, i) => i)
  const draw = (shown: (n: number) => boolean) =>
    renderToStaticMarkup(<Packs items={items} shown={shown} className="liste" height={5}>{(n) => <li key={n}>{n}</li>}</Packs>)
      .split('<ul').slice(1).map((ul) => [...ul.matchAll(/<li>(\d+)<\/li>/g)].map((m) => +m[1]))
  expect(draw(() => true)).toEqual([items.slice(0, 20), items.slice(20, 40), items.slice(40)])
  expect(draw((n) => n === 3 || n > 42)).toEqual([[3], [43, 44]])
})
