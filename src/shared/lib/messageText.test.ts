import { describe, expect, it } from 'vitest'
import { isBlankMessage, isSendableMessage } from './messageText'

describe('messageText', () => {
  it.each(['', '   ', '\n\t'])('rejects blank message %j', (text) => {
    expect(isBlankMessage(text)).toBe(true)
    expect(isSendableMessage(text)).toBe(false)
  })

  it('accepts non-blank text within the length limit', () => {
    expect(isSendableMessage('Привет')).toBe(true)
  })
})
