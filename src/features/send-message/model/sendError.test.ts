import { describe, expect, it } from 'vitest'
import { resolveSettledSendFailure } from './sendError'

describe('resolveSettledSendFailure', () => {
  it.each([
    { error: { kind: 'timeout' }, status: 'uncertain' },
    { error: { kind: 'network' }, status: 'uncertain' },
    { error: { kind: 'invalidResponse' }, status: 'uncertain' },
    { error: { kind: 'unknown' }, status: 'uncertain' },
    { error: { kind: 'aborted' }, status: 'uncertain' },
    { error: { name: 'AbortError', message: 'Aborted' }, status: 'uncertain' },
    { error: { kind: 'http', status: 408 }, status: 'uncertain' },
    { error: { kind: 'http', status: 500 }, status: 'uncertain' },
    { error: { kind: 'http', status: 502 }, status: 'uncertain' },
    { error: { kind: 'http', status: 503 }, status: 'uncertain' },
    { error: { kind: 'http', status: 504 }, status: 'uncertain' },
    { error: { kind: 'http', status: 599 }, status: 'uncertain' },
    { error: { kind: 'invalidInput' }, status: 'failed' },
    { error: { kind: 'clientUnavailable' }, status: 'failed' },
    { error: { kind: 'http', status: 400 }, status: 'failed' },
    { error: { kind: 'http', status: 401 }, status: 'failed' },
    { error: { kind: 'http', status: 403 }, status: 'failed' },
    { error: { kind: 'http', status: 429 }, status: 'failed' },
  ] as const)('maps $error.kind/$error.status to $status', ({ error, status }) => {
    expect(resolveSettledSendFailure(error).status).toBe(status)
  })
})
