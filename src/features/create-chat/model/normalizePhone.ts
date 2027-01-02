import { isCanonicalPhoneNumber } from '@/shared/lib/phoneNumber'

export type PhoneNormalizationResult =
  { ok: true; phoneNumber: string } | { ok: false; error: string }

const EMPTY_PHONE_ERROR = 'Введите номер телефона'
const INVALID_PHONE_ERROR =
  'Введите международный номер с кодом страны. Используйте цифры и, при необходимости, +, пробелы, скобки или дефисы.'

export function normalizePhoneNumber(rawValue: string): PhoneNormalizationResult {
  const trimmed = rawValue.trim()

  if (trimmed === '') {
    return { ok: false, error: EMPTY_PHONE_ERROR }
  }

  const hasLeadingPlus = trimmed.startsWith('+')
  const unsigned = hasLeadingPlus ? trimmed.slice(1) : trimmed

  if (unsigned.includes('+')) {
    return { ok: false, error: INVALID_PHONE_ERROR }
  }

  // Keep only documented separators. Letters and other punctuation stay and fail the digit check.
  const digits = unsigned.replace(/[\s()-]/g, '')

  if (!isCanonicalPhoneNumber(digits)) {
    return { ok: false, error: INVALID_PHONE_ERROR }
  }

  return { ok: true, phoneNumber: digits }
}
