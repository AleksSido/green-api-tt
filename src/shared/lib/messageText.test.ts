import { describe, expect, it } from 'vitest'
import { countMessageCharacters, isBlankMessage, isSendableMessage } from './messageText'

describe('messageText', () => {
  it.each(['', '   ', '\n\t'])('rejects blank message %j', (text) => {
    expect(isBlankMessage(text)).toBe(true)
    expect(isSendableMessage(text)).toBe(false)
  })

  it('accepts non-blank text within the length limit', () => {
    expect(isSendableMessage('Привет')).toBe(true)
  })

  it.each([
    [4095, true],
    [4096, true],
    [4097, false],
  ])('treats ASCII length %i as sendable=%s', (length, accepted) => {
    const text = 'a'.repeat(length)
    expect(countMessageCharacters(text)).toBe(length)
    expect(isSendableMessage(text)).toBe(accepted)
  })

  it('counts one astral emoji as a single character at the length boundary', () => {
    const accepted = `${'a'.repeat(4095)}😀`
    const rejected = `${'a'.repeat(4096)}😀`

    expect(countMessageCharacters(accepted)).toBe(4096)
    expect(isSendableMessage(accepted)).toBe(true)
    expect(countMessageCharacters(rejected)).toBe(4097)
    expect(isSendableMessage(rejected)).toBe(false)
  })
})
