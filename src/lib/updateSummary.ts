import type { UpdateSummary } from './api'

/** « un lien », « une union », « 3 liens » ; `one` commence par son article. */
const n = (count: number, one: string, many: string) => (count === 1 ? one : `${count.toLocaleString('fr-FR')} ${many}`)

/** « 3 nouvelles personnes, 12 fiches complétées, 2 documents » : ce que la mise à jour apporte. */
export function updateParts(s: UpdateSummary): string[] {
  const parts: string[] = []
  if (s.added) parts.push(n(s.added, 'une nouvelle personne', 'nouvelles personnes'))
  if (s.completed) parts.push(n(s.completed, 'une fiche complétée', 'fiches complétées'))
  if (s.links) parts.push(n(s.links, 'un lien de parenté', 'liens de parenté'))
  if (s.unions) parts.push(n(s.unions, 'une union', 'unions'))
  if (s.documents) parts.push(n(s.documents, 'un document', 'documents'))
  if (s.sources) parts.push(n(s.sources, 'une source', 'sources'))
  if (s.citations) parts.push(n(s.citations, 'une source citée sur une fiche', 'sources citées sur les fiches'))
  if (s.readings) parts.push(n(s.readings, 'une lecture d’acte', 'lectures d’actes'))
  if (s.highlights) parts.push(n(s.highlights, 'un choix parmi les personnes remarquables', 'choix parmi les personnes remarquables'))
  if (s.residences) parts.push(n(s.residences, 'un lieu de vie', 'lieux de vie'))
  if (s.personal_notes) parts.push(n(s.personal_notes, 'des notes personnelles sur une personne', 'personnes avec des notes personnelles'))
  if (s.leads) parts.push(n(s.leads, 'une piste à vérifier', 'pistes à vérifier'))
  if (s.corrected_texts) parts.push(n(s.corrected_texts, 'un texte relu et corrigé, qui remplace l’ancien', 'textes relus et corrigés, qui remplacent les anciens'))
  return parts
}

/** Liste lisible : « a, b et c ». */
export function joinFr(parts: string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} et ${parts[parts.length - 1]}`
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)

/** Phrase d'explication au-dessus de l'aperçu. */
export function updateIntro(s: UpdateSummary): string {
  const recognized =
    s.matched === s.persons
      ? `Les ${s.persons.toLocaleString('fr-FR')} personnes de la sauvegarde sont toutes reconnues dans votre arbre.`
      : `Sur ${s.persons.toLocaleString('fr-FR')} personnes dans la sauvegarde, ${s.matched.toLocaleString('fr-FR')} sont déjà dans votre arbre.`
  const parts = updateParts(s)
  const brings = parts.length ? ` Elle apporte : ${joinFr(parts)}.` : ''
  const diff = s.differences.length
    ? s.replaced
      ? ` ${cap(n(s.differences.length, 'une information diffère', 'informations diffèrent'))} : celles de la sauvegarde remplaceront les vôtres.`
      : ` ${cap(n(s.differences.length, 'une information diffère', 'informations diffèrent'))} : les vôtres sont gardées (la liste s’affichera ensuite).`
    : ''
  const alike = s.uncertain.length
    ? ` ${cap(n(s.uncertain.length, 'une personne ajoutée ressemble', 'personnes ajoutées ressemblent'))} à une fiche déjà là : vous pourrez les comparer ensuite.`
    : ''
  return `${recognized}${brings}${alike}${diff} Rien n’est supprimé. Vérifiez les changements avant de les enregistrer ; vous pourrez revenir en arrière depuis l’historique.`
}
