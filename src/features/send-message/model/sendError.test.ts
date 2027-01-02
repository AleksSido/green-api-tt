import { describe, expect, it } from 'vitest'
import { resolveSettledSendFailure } from './sendError'

describe('resolveSettledSendFailure', () => {
  it.each([
    { error: { kind: 'timeout' }, status: 'uncertain', mapped: 'timeout' },
    { error: { kind: 'timeout', name: 'AbortError' }, status: 'uncertain', mapped: 'timeout' },
    { error: { kind: 'network' }, status: 'uncertain', mapped: 'network' },
    { error: { kind: 'invalidResponse' }, status: 'uncertain', mapped: 'invalidResponse' },
    { error: { kind: 'unknown' }, status: 'uncertain', mapped: 'unknown' },
    { error: { kind: 'aborted' }, status: 'uncertain', mapped: 'unknown' },
    { error: { name: 'AbortError', message: 'Aborted' }, status: 'uncertain', mapped: 'unknown' },
    {
      error: new DOMException('Aborted', 'AbortError'),
      status: 'uncertain',
      mapped: 'unknown',
    },
    { error: { kind: 'http', status: 408 }, status: 'uncertain', mapped: 'unknown' },
    { error: { kind: 'http', status: 500 }, status: 'uncertain', mapped: 'serviceUnavailable' },
    { error: { kind: 'http', status: 502 }, status: 'uncertain', mapped: 'serviceUnavailable' },
    { error: { kind: 'http', status: 503 }, status: 'uncertain', mapped: 'serviceUnavailable' },
    { error: { kind: 'http', status: 504 }, status: 'uncertain', mapped: 'serviceUnavailable' },
    { error: { kind: 'http', status: 599 }, status: 'uncertain', mapped: 'serviceUnavailable' },
    { error: { kind: 'invalidInput' }, status: 'failed', mapped: 'invalidInput' },
    { error: { kind: 'clientUnavailable' }, status: 'failed', mapped: 'clientUnavailable' },
    { error: { kind: 'http', status: 400 }, status: 'failed', mapped: 'unknown' },
    { error: { kind: 'http', status: 401 }, status: 'failed', mapped: 'accessDenied' },
    { error: { kind: 'http', status: 403 }, status: 'failed', mapped: 'accessDenied' },
    { error: { kind: 'http', status: 429 }, status: 'failed', mapped: 'rateLimited' },
  ] as const)('maps $error.kind/$error.status to $status/$mapped', ({ error, status, mapped }) => {
    expect(resolveSettledSendFailure(error)).toEqual({ status, error: mapped })
  })
})
