import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHECK_TIMEOUT_MS, checkErrorMessage, percentOf, withTimeout } from './updates'

describe('percentOf', () => {
  it('calcule le pourcentage téléchargé', () => {
    expect(percentOf(0, 200)).toBe(0)
    expect(percentOf(50, 200)).toBe(25)
    expect(percentOf(200, 200)).toBe(100)
  })
  it('ne dépasse jamais 100 %', () => {
    expect(percentOf(300, 200)).toBe(100)
  })
  it('renvoie null si la taille totale est inconnue', () => {
    expect(percentOf(50, undefined)).toBeNull()
    expect(percentOf(50, 0)).toBeNull()
  })
})

describe('recherche sans réponse', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('abandonne après le délai, avec un message clair', async () => {
    const failed = withTimeout(new Promise(() => {}), CHECK_TIMEOUT_MS).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS)
    expect(checkErrorMessage(await failed, true)).toContain('pas de réponse')
  })
  it('rend la réponse ou l’erreur arrivée à temps', async () => {
    await expect(withTimeout(Promise.resolve('0.17.0'), 1000)).resolves.toBe('0.17.0')
    await expect(withTimeout(Promise.reject(new Error('non')), 1000)).rejects.toThrow('non')
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('checkErrorMessage', () => {
  it('montre nos messages sur téléphone, jamais ceux de Tauri en anglais sur ordinateur', () => {
    expect(checkErrorMessage(new Error('GitHub reçoit trop de demandes.'), true)).toBe('GitHub reçoit trop de demandes.')
    expect(checkErrorMessage(new Error('error sending request'), false)).toContain('Vérifiez la connexion')
  })
})
