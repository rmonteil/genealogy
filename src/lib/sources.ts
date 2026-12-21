import type { AiReading, CitationEvent, EvidenceQuality, SourceKind } from './types'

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

/** Lecture de l'acte : par une personne ou par une IA (Claude…), relue ou non. */
export const AI_READINGS: Record<AiReading, { label: string; help: string }> = {
  '': { label: 'Lu par une personne', help: 'J’ai lu l’acte moi-même, ou quelqu’un l’a lu pour moi.' },
  'a-verifier': { label: 'Lu par l’IA, à vérifier', help: 'Une IA (Claude…) a lu l’acte. Ses erreurs sont plausibles : il faut relire noms et dates sur l’image.' },
  verifiee: { label: 'Lu par l’IA, vérifié', help: 'Une IA a lu l’acte, puis j’ai relu sa lecture mot à mot sur l’image.' },
}
