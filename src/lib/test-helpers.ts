import type { Person, Sex } from './types'

/** Fiche minimale pour les tests (décédée par défaut). */
export const person = (id: string, sex: Sex, birth_date = '', death_date = '', extra: Partial<Person> = {}): Person => ({
  id,
  tree_id: 't',
  first_names: id,
  last_name: 'Test',
  birth_name: '',
  sex,
  birth_date,
  birth_place: '',
  death_date,
  death_place: '',
  is_deceased: true,
  occupation: '',
  notes: '',
  photo_document_id: null,
  wikipedia_url: '',
  ...extra,
})
