import { describe, expect, it } from 'vitest'
import { familyName, fullName, usageName, usageText } from './family'
import { displayName } from './reports'
import { person } from './test-helpers'

describe('nom de naissance et nom d’épouse', () => {
  it('montre le nom de naissance et garde le nom d’épouse', () => {
    const lea = person('Léa', 'F', '', '', { last_name: 'MARTIN', birth_name: 'ROSSI' })
    expect(fullName(lea)).toBe('Léa ROSSI')
    expect(usageName(lea)).toBe('MARTIN')
    expect(displayName(lea)).toBe('Léa ROSSI (épouse MARTIN)')
  })

  it('ne parle pas de nom d’épouse quand il n’y en a pas', () => {
    expect(usageText(person('Léa', 'F', '', '', { last_name: 'ROSSI' }))).toBe('')
    expect(usageText(person('Léa', 'F', '', '', { last_name: 'Rossi', birth_name: 'ROSSI' }))).toBe('')
    expect(usageText(person('Léa', 'F', '', '', { last_name: '', birth_name: 'ROSSI' }))).toBe('')
  })

  it('garde le nom de famille sans nom de naissance, et dit « nom d’usage » pour un homme', () => {
    expect(familyName(person('Luc', 'M', '', '', { last_name: 'MARTIN', birth_name: ' ' }))).toBe('MARTIN')
    expect(usageText(person('Luc', 'M', '', '', { last_name: 'MARTIN', birth_name: 'ROSSI' }))).toBe('nom d’usage MARTIN')
  })
})
