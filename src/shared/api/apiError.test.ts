import { describe, expect, it } from 'vitest'
import { CREDENTIAL_MARKERS, FAKE_CREDENTIALS } from '@/test/fixtures'
import { containsMarker } from '@/test/hygiene'
import { isAbortError, normalizeApiError, sanitizeApiError } from './apiError'

const SECRET = FAKE_CREDENTIALS.apiTokenInstance

describe('apiError', () => {
  it.each([
    { input: { kind: 'timeout' }, expected: { kind: 'timeout' } },
    { input: { kind: 'network' }, expected: { kind: 'network' } },
    { input: { kind: 'unknown' }, expected: { kind: 'unknown' } },
    { input: { kind: 'http', status: 504 }, expected: { kind: 'http', status: 504 } },
    { input: { kind: 'aborted' }, expected: { kind: 'aborted' } },
  ])('returns a fresh allowlisted $expected.kind error', ({ input, expected }) => {
    const dirty = {
      ...input,
      message: `provider failed ${SECRET}`,
      stack: `stack ${SECRET}`,
      cause: { url: `https://api.green-api.com/${SECRET}` },
      extra: SECRET,
    }

    const normalized = normalizeApiError(dirty)
    expect(normalized).toEqual(expected)
    expect(normalized).not.toBe(dirty)
    expect(containsMarker(normalized, CREDENTIAL_MARKERS)).toBe(false)
  })

  it('treats malformed HTTP status and unrecognized shapes as unknown', () => {
    expect(normalizeApiError({ kind: 'http', status: 500.5, message: SECRET })).toEqual({
      kind: 'unknown',
    })
    expect(normalizeApiError({ kind: 'http', status: '500', token: SECRET })).toEqual({
      kind: 'unknown',
    })
    expect(normalizeApiError({ kind: 'exploded', detail: SECRET })).toEqual({ kind: 'unknown' })
    expect(normalizeApiError(new TypeError(`Failed to fetch ${SECRET}`))).toEqual({
      kind: 'unknown',
    })
  })

  it('recognizes native, serialized and discriminant abort errors', () => {
    expect(isAbortError(new DOMException('Aborted', 'AbortError'))).toBe(true)
    expect(isAbortError(Object.assign(new Error('Aborted'), { name: 'AbortError' }))).toBe(true)
    expect(
      isAbortError({
        name: 'AbortError',
        message: `Aborted ${SECRET}`,
        stack: SECRET,
      }),
    ).toBe(true)
    expect(isAbortError({ kind: 'aborted', message: SECRET })).toBe(true)
    expect(normalizeApiError({ name: 'AbortError', message: SECRET })).toEqual({ kind: 'aborted' })
  })

  it('keeps timeout when the caller signal is already aborted', () => {
    const controller = new AbortController()
    controller.abort()

    expect(sanitizeApiError({ kind: 'timeout', message: SECRET }, controller.signal)).toEqual({
      kind: 'timeout',
    })
    expect(sanitizeApiError({ name: 'AbortError', message: SECRET }, controller.signal)).toEqual({
      kind: 'aborted',
    })
  })
})
