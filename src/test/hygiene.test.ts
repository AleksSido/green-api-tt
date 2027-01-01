import { describe, expect, it } from 'vitest'
import { containsMarker } from './hygiene'

const MARKER = 'SYNTHETIC_SECRET_MARKER'

describe('containsMarker', () => {
  it('detects synthetic markers in nested action payloads, metadata and errors', () => {
    expect(
      containsMarker(
        {
          type: 'test/action',
          payload: { credentials: { token: MARKER } },
        },
        [MARKER],
      ),
    ).toBe(true)

    expect(
      containsMarker(
        {
          type: 'test/action',
          meta: { arg: { originalArgs: { nested: [{ value: MARKER }] } } },
        },
        [MARKER],
      ),
    ).toBe(true)

    expect(
      containsMarker(
        {
          type: 'test/action',
          error: new Error(`provider failed: ${MARKER}`),
        },
        [MARKER],
      ),
    ).toBe(true)

    expect(
      containsMarker(
        {
          type: 'test/action',
          payload: {
            items: [{ details: { cause: { message: MARKER } } }],
          },
        },
        [MARKER],
      ),
    ).toBe(true)
  })

  it('does not report markers for safe nested structures', () => {
    expect(
      containsMarker(
        {
          type: 'session/connectionFailed',
          payload: { error: 'accessDenied' },
          meta: { requestId: 'req-1', requestStatus: 'rejected' },
          error: { message: 'Rejected' },
        },
        [MARKER, 'FAKE_TOKEN_SECRET_MARKER_abc/+', 'https://api.green-api.com'],
      ),
    ).toBe(false)

    expect(containsMarker({ ok: true, items: ['safe', { status: 401 }] }, [MARKER])).toBe(false)
    expect(containsMarker(null, [MARKER])).toBe(false)
    expect(containsMarker(undefined, [MARKER])).toBe(false)
  })
})
