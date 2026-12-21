import type { CitationEvent, EvidenceQuality, SourceKind } from './types'

export const SOURCE_KINDS: Record<SourceKind, string> = {
  'etat-civil': 'État civil',
  paroisse: 'Registre paroissial',
  recensement: 'Recensement',
  militaire: 'Registre militaire',
  notaire: 'Acte de notaire',
  base: 'Base ou arbre en ligne',
  livre: 'Livre ou article',
  temoignage: 'Témoignage',
  autre: 'Autre',
}

export const EVENTS: Record<CitationEvent, string> = {
  general: 'Toute la fiche',
  naissance: 'Naissance',
  bapteme: 'Baptême',
  mariage: 'Mariage',
  deces: 'Décès',
  inhumation: 'Inhumation',
  recensement: 'Recensement',
  autre: 'Autre',
}

/** Qualité de la preuve, expliquée simplement. */
export const QUALITIES: Record<EvidenceQuality, { label: string; help: string }> = {
  original: { label: 'Acte original', help: 'J’ai vu l’acte lui-même (ou sa photo).' },
  copie: { label: 'Copie ou relevé', help: 'Une copie, un relevé ou un index fait à partir de l’acte.' },
  indirect: { label: 'Arbre ou témoignage', help: 'Un arbre en ligne, un souvenir de famille : à vérifier.' },
  supposition: { label: 'Supposition', help: 'Une déduction, sans document.' },
}
