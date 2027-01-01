import { describe, expect, it } from 'vitest'
import {
  normalizeCredentials,
  validateCredentialField,
  validateCredentials,
} from './validateCredentials'

describe('validateCredentials', () => {
  it('trims credential fields', () => {
    expect(
      normalizeCredentials({
        idInstance: '  000123  ',
        apiTokenInstance: '  token-value  ',
      }),
    ).toEqual({
      idInstance: '000123',
      apiTokenInstance: 'token-value',
    })
  })

  it('requires both fields after trimming', () => {
    expect(validateCredentials({ idInstance: '   ', apiTokenInstance: '' })).toEqual({
      idInstance: 'Введите ID инстанса',
      apiTokenInstance: 'Введите API-токен',
    })
  })

  it('accepts a numeric instance ID and rejects other characters', () => {
    expect(validateCredentialField('idInstance', '000123')).toBeUndefined()
    expect(validateCredentialField('idInstance', '12a')).toBe(
      'ID инстанса должен содержать только цифры',
    )
    expect(validateCredentialField('apiTokenInstance', 'token')).toBeUndefined()
  })
})
