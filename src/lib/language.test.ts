import { describe, expect, it } from 'vitest'
import { foreignLanguage } from './language'

describe('langue d’un acte', () => {
  it.each([
    ['latin', 'Orso Bartholomæus filius Petri, et Annæ Martæ ortæ Orso jugalium natus die secunda Jannuarj dieque sequenti a me infrascripto baptisatus'],
    ['italien', 'è morta Merlo Maria Antonia d’anni sessantatre nativa di Ingria, figlia del fu Giuseppe Vesco e della fu Maria Cattarina Poletto'],
    ['allemand', 'Vor dem unterzeichneten Standesbeamten erschien heute, der Persönlichkeit nach bekannt, der Zimmermann Théodule Devaux'],
    ['anglais', 'John son of William Smith and Mary his wife was baptized on the third day of May in this parish'],
    ['espagnol', 'En la villa de Laredo el dia tres de mayo nació un niño hijo legítimo de Juan Pérez y de María su esposa'],
    ['néerlandais', 'Heden den derden dag van de maand mei is voor ons verschenen Jan de Vries, oud dertig jaar, wonende te Gent'],
  ])('%s', (name, text) => expect(foreignLanguage(text)).toBe(name))
  it('le français d’autrefois n’est pas une langue étrangère', () => {
    expect(foreignLanguage('Le 14e Aoust 1707 naquit une fille à François la pointe et à Jeanne la lance sa femme elle fut nommée Jeanne')).toBeNull()
    expect(foreignLanguage('Merlo Orso Gallo Bianco Betassa Poletto Vesco Rastoldo Querio')).toBeNull()
    expect(foreignLanguage('filius Petri')).toBeNull()
  })
  it('croit ce que dit la fiche, et signale une langue inconnue', () => {
    expect(foreignLanguage('filius Petri', 'Transcription (latin)')).toBe('latin')
    expect(foreignLanguage('Ezernyolcszáz húsz évben kereszteltetett János fia '.repeat(8))).toBe('autre')
  })
})
