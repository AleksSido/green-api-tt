import { describe, expect, it } from 'vitest'
import { normalizePhoneNumber } from './normalizePhone'

describe('normalizePhoneNumber', () => {
  it.each([
    ['+7 999 123-45-67', '79991234567'],
    ['7 (999) 123-45-67', '79991234567'],
    ['79991234567', '79991234567'],
    ['  +1 202 555 0147  ', '12025550147'],
  ])('normalizes %s to %s', (input, phoneNumber) => {
    expect(normalizePhoneNumber(input)).toEqual({ ok: true, phoneNumber })
  })

  it('rejects a blank value', () => {
    expect(normalizePhoneNumber('   ')).toEqual({
      ok: false,
      error: 'Введите номер телефона',
    })
  })

  it.each(['0123', '7999abc', '+7+999', '1234567890123456', '++7999', '999-12-34 ext'])(
    'rejects invalid input %s',
    (input) => {
      const result = normalizePhoneNumber(input)
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toMatch(/международный номер/)
      }
    },
  )
})
