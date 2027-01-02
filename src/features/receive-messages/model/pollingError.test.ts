import { describe, expect, it } from 'vitest'
import { classifyPollingFailure } from './pollingError'

describe('classifyPollingFailure', () => {
  it('keeps timeout as a transient failure even when the error looks aborted', () => {
    expect(classifyPollingFailure({ kind: 'timeout' })).toBe('transient')
    expect(classifyPollingFailure({ kind: 'timeout', name: 'AbortError' })).toBe('transient')
  })

  it('treats intentional cancellation as aborted', () => {
    expect(classifyPollingFailure({ kind: 'aborted' })).toBe('aborted')
    expect(classifyPollingFailure(new DOMException('Aborted', 'AbortError'))).toBe('aborted')
    expect(classifyPollingFailure({ name: 'AbortError', message: 'Aborted' })).toBe('aborted')
  })

  it('classifies authentication, configuration, unknown and HTTP failures', () => {
    expect(classifyPollingFailure({ kind: 'http', status: 401 })).toBe('auth')
    expect(classifyPollingFailure({ kind: 'http', status: 403 })).toBe('auth')
    expect(classifyPollingFailure({ kind: 'http', status: 400 })).toBe('configuration')
    expect(classifyPollingFailure({ kind: 'http', status: 404 })).toBe('configuration')
    expect(classifyPollingFailure({ kind: 'clientUnavailable' })).toBe('unavailable')
    expect(classifyPollingFailure({ kind: 'network' })).toBe('transient')
    expect(classifyPollingFailure(new TypeError('Failed to fetch'))).toBe('transient')
  })
})
