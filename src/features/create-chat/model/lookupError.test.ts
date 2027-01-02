import { describe, expect, it } from 'vitest'
import { mapApiErrorToLookupError } from './lookupError'

describe('mapApiErrorToLookupError', () => {
  it('treats intentional cancellation as silent and keeps timeout distinct', () => {
    expect(mapApiErrorToLookupError({ kind: 'aborted' })).toBeNull()
    expect(mapApiErrorToLookupError(new DOMException('Aborted', 'AbortError'))).toBeNull()
    expect(mapApiErrorToLookupError({ name: 'AbortError', message: 'Aborted' })).toBeNull()
    expect(mapApiErrorToLookupError({ kind: 'timeout' })).toBe('timeout')
    expect(mapApiErrorToLookupError({ kind: 'timeout', name: 'AbortError' })).toBe('timeout')
  })

  it('classifies network, unknown and HTTP lookup failures', () => {
    expect(mapApiErrorToLookupError({ kind: 'network' })).toBe('network')
    expect(mapApiErrorToLookupError(new TypeError('Failed to fetch'))).toBe('unknown')
    expect(mapApiErrorToLookupError({ kind: 'http', status: 401 })).toBe('accessDenied')
    expect(mapApiErrorToLookupError({ kind: 'http', status: 429 })).toBe('rateLimited')
    expect(mapApiErrorToLookupError({ kind: 'http', status: 503 })).toBe('serviceUnavailable')
  })
})
