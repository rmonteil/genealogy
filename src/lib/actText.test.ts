import { describe, expect, it } from 'vitest'
import { correctedLayout, parseDescription, parseLayout, parseReading, proposals, replaceInReading, replaceWord, translateReading, withTranslation, wordsOf, wordSpan, type Layout } from './actText'

const words = (t: string) => wordsOf(t, 0, t.length)

describe('mots d’un acte', () => {
  it('réunit un mot et son doute', () => {
    const w = words('fille de margueritte Ritier [?], ces pere')
    expect(w.map((x) => x.text)).toEqual(['fille', 'de', 'margueritte', 'Ritier [?],', 'ces', 'pere'])
    expect(w[3]).toMatchObject({ doubt: 'incertain', first: 3, last: 4 })
    expect(w[4]).toMatchObject({ first: 5, last: 5, doubt: null })
  })
  it('garde entier un choix entre crochets, et ne prend pas une abréviation développée pour un doute', () => {
    const w = words('Elise [Fillon ou Tillon ?] aud[it] an [...] [illisible] [sic]')
    expect(w.map((x) => [x.text, x.doubt])).toEqual([
      ['Elise', null], ['[Fillon ou Tillon ?]', 'incertain'], ['aud[it]', null], ['an', null], ['[...]', null], ['[illisible]', 'illisible'], ['[sic]', null],
    ])
  })
  it('un crochet jamais refermé n’avale pas la ligne', () => {
    expect(words('Jean [fils de Pierre').map((x) => x.text)).toEqual(['Jean', '[fils', 'de', 'Pierre'])
  })
  it('propose les lectures possibles', () => {
    const p = (t: string) => proposals(words(t)[0])
    expect(p('Ritier [?]')).toEqual(['Ritier'])
    expect(p('Ritier [?],')).toEqual(['Ritier,'])
    expect(p('[Fillon ou Tillon ?]')).toEqual(['Fillon', 'Tillon'])
    expect(p('[Hirmont ?],')).toEqual(['Hirmont,'])
    expect(p('Mah[u ?]')).toEqual(['Mahu'])
    expect(p('[illisible]')).toEqual([])
  })
})

describe('transcription complète', () => {
  const old = 'Transcription (extraits) : « [...] Jean, fils de [...] ». Signatures : « Petit ».\n\nTraduction (faite par Claude, à vérifier) : « vieux »'
  const whole = 'Transcription complète (latin, lue par Claude le 1er janvier 2027, à vérifier) : « En marge : Jean\nJoannes filius “Petri” »\n\nTraduction (faite par Claude, à vérifier) : « neuf »'
  it('remplace à l’écran l’extrait écrit avant elle', () => {
    const act = parseDescription(`${old}\n\n${whole}`)
    expect(act.passages).toHaveLength(1)
    expect(act.passages[0].lines).toHaveLength(2)
    expect([act.modern, act.language]).toEqual(['neuf', 'latin'])
  })
  it('sans elle, l’extrait reste', () => {
    const act = parseDescription(old)
    expect([act.passages.length, act.modern]).toEqual([2, 'vieux'])
  })
})

describe('lecture par Claude', () => {
  const text = 'TRANSCRIPTION\nLe Nom Luy\nJean Ritier [?]\n\nFRANÇAIS COURANT\nLe nom lui…\nEN CLAIR\nUn baptême.'
  const act = parseReading(text)
  const lines = act.passages[0].lines
  it('sépare l’acte, le français courant et le résumé', () => {
    expect(lines.map((l) => l.words.map((w) => w.text))).toEqual([['Le', 'Nom', 'Luy'], ['Jean', 'Ritier [?]']])
    expect([act.modern, act.clear]).toEqual(['Le nom lui…', 'Un baptême.'])
  })
  it('lit aussi les anciennes lectures, sans français courant', () => {
    expect(parseReading('TRANSCRIPTION\nL’an mil\nEN CLAIR\nUn acte.')).toMatchObject({ modern: '', clear: 'Un acte.' })
    expect(parseReading('texte libre').passages[0].lines).toHaveLength(1)
  })
  const layout: Layout = [null, { at: [0.1, 0.5, 0.9, 0.5, 0.05], words: [[0.1, 0.3], [0.4, 0.6], null] }]
  it('refuse des places qui ne vont pas avec le texte', () => {
    expect(parseLayout(JSON.stringify(layout), lines)).toEqual(layout)
    expect(parseLayout(JSON.stringify(layout.slice(1)), lines)).toEqual([])
    expect(parseLayout('{', lines)).toEqual([])
    // un mot de plus que prévu : la ligne reste, pas les mots
    const other = parseReading(text.replace('Jean', 'Jean Louis')).passages[0].lines
    expect(parseLayout(JSON.stringify(layout), other)[1]).toEqual({ at: layout[1]!.at, words: [] })
  })
  it('un nom corrigé l’est aussi dans le français courant et le résumé', () => {
    const t = 'TRANSCRIPTION\nJean Ritier [?], fils\nRitier\nFRANÇAIS COURANT\nJean Ritier [?] est fils.\nEN CLAIR\nPère : Ritier [?].'
    const w = parseReading(t).passages[0].lines[0].words[1]
    expect(replaceInReading(t, w, 'Ritiez,')).toBe('TRANSCRIPTION\nJean Ritiez, fils\nRitier\nFRANÇAIS COURANT\nJean Ritiez est fils.\nEN CLAIR\nPère : Ritiez.')
  })
  it('corrige un mot sans toucher au reste, et garde sa place', () => {
    const w = lines[1].words[1]
    const next = replaceWord(text, w, ' Ritiez ')
    expect(next).toBe(text.replace('Ritier [?]', 'Ritiez'))
    const after = parseReading(next).passages[0].lines
    const kept = parseLayout(correctedLayout(layout, 1, w, 'Ritiez'), after)
    expect(wordSpan(kept[1], after[1].words[1])).toEqual([0.4, 0.6])
    // un mot remplacé par deux : on ne sait plus où est chacun
    const two = parseReading(replaceWord(text, w, 'de Ritiez')).passages[0].lines
    const places = parseLayout(correctedLayout(layout, 1, w, 'de Ritiez'), two)
    expect(two[1].words.map((x) => wordSpan(places[1], x))).toEqual([[0.1, 0.3], null, null])
  })
})

describe('transcription dans la fiche', () => {
  it('ne prend que les passages de l’acte', () => {
    const d = 'Jugement qui change « Sanois » en « de Sanoit ».\nTranscription (latin) : « Gallo Maria\nfilia ». En marge : « 53 ». Lu par Claude.'
    const p = parseDescription(d).passages
    expect(p.map((x) => x.label)).toEqual(['Transcription (latin)', 'En marge'])
    expect(p[0].lines).toHaveLength(2)
    const w = p[0].lines[1].words[0]
    expect(d.slice(w.start, w.end)).toBe('filia')
    expect(replaceWord(d, w, 'filius')).toBe(d.replace('filia', 'filius'))
  })
  it('rien à lire sans transcription', () => {
    expect(parseDescription('Le surnom « Sanois ». Signatures : « Jean ».').passages).toEqual([])
  })
})

describe('acte dans une autre langue', () => {
  const act = 'Merlo Joseph filius Michaelis et Mariæ Bianco natus die vigesima aprilis et die sequenti baptizatus'
  it('la traduction de la fiche se lit à part, la transcription ne change pas', () => {
    const d = `Registre latin. Transcription : « ${act} ». Lu par Claude, à vérifier.`
    expect(parseDescription(d)).toMatchObject({ modern: '', language: 'latin' })
    const next = withTranslation(d, ' Merlo Joseph, dit « Besso », est né le 20 avril.\nBaptisé le lendemain. ')
    expect(next.startsWith(d)).toBe(true)
    expect(parseDescription(next).passages).toEqual(parseDescription(d).passages)
    expect(parseDescription(next).modern).toBe('Merlo Joseph, dit “Besso”, est né le 20 avril.\nBaptisé le lendemain.')
  })
  it('lit aussi une traduction sans guillemets, et des guillemets dans l’acte', () => {
    const p = parseDescription(`Transcription (latin) : « Gallo [sous « Gallo », Ronciet ?] ${act} ».\nTraduction : né le 20 avril.\nEn marge : rien.`)
    expect(p.modern).toBe('né le 20 avril.')
    expect(p.passages.map((x) => x.label)).toEqual(['Transcription (latin)'])
    expect(p.passages[0].lines[0].words.slice(0, 3).map((w) => w.text)).toEqual(['Gallo', '[sous « Gallo », Ronciet ?]', 'Merlo'])
  })
  it('complète une ancienne lecture', () => {
    const old = `TRANSCRIPTION\n${act}\nEN CLAIR\nUn baptême.`
    const next = translateReading(old, 'Merlo Joseph…')
    expect(next).toBe(`TRANSCRIPTION\n${act}\nFRANÇAIS COURANT\nMerlo Joseph…\nEN CLAIR\nUn baptême.`)
    expect(parseReading(next).passages).toEqual(parseReading(old).passages)
    expect(parseReading(translateReading(act, 'Traduit'))).toMatchObject({ modern: 'Traduit', language: 'latin' })
  })
  it('un nom confirmé dans la fiche l’est aussi dans la traduction', () => {
    const d = withTranslation(`Transcription (latin) : « ${act} Rastoldo [?] ».`, 'fils de Rastoldo [?].')
    const w = parseDescription(d).passages[0].lines[0].words.at(-1)!
    expect(replaceInReading(d, w, 'Rastoldo')).toBe(d.replaceAll('Rastoldo [?]', 'Rastoldo'))
  })
})
