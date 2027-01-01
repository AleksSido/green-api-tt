import { describe, expect, it } from 'vitest'
import { connect } from '@/app/store/connectionThunks'
import { connectionFailed, connectionStarted } from '@/features/connection/model/sessionSlice'
import {
  emptyResponse,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CREDENTIAL_MARKERS, FAKE_CREDENTIALS, PHONE_A } from '@/test/fixtures'
import { containsMarker } from '@/test/hygiene'
import { cleanupTestStore, createTestStore } from '@/test/store'
import { greenApi } from './greenApi'
import { createGreenApiClient } from './greenApiClient'

const client = () =>
  createGreenApiClient({
    idInstance: `  ${FAKE_CREDENTIALS.idInstance}  `,
    apiTokenInstance: `  ${FAKE_CREDENTIALS.apiTokenInstance}  `,
  })

describe('greenApiClient', () => {
  it('sends representative GET, POST and DELETE requests through the real client', async () => {
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'checkAccount') {
        return jsonResponse({ exist: true, chatId: '10000000', username: 'Анна' })
      }
      if (methodName === 'sendMessage') {
        return jsonResponse({ idMessage: 'MSG-1' })
      }
      if (methodName === 'receiveNotification') {
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const api = client()
    await expect(api.getStateInstance()).resolves.toEqual({ stateInstance: 'authorized' })
    await expect(api.checkAccount(PHONE_A)).resolves.toEqual({
      exist: true,
      chatId: '10000000',
      username: 'Анна',
    })
    await expect(api.sendMessage({ chatId: '10000000', message: 'Привет' })).resolves.toEqual({
      idMessage: 'MSG-1',
    })
    await expect(api.receiveNotification()).resolves.toEqual({ kind: 'idle' })
    await expect(api.deleteNotification(42)).resolves.toEqual({ result: true })

    expect(calls.map((call) => [readMethodName(call.url), call.method])).toEqual([
      ['getStateInstance', 'GET'],
      ['checkAccount', 'POST'],
      ['sendMessage', 'POST'],
      ['receiveNotification', 'GET'],
      ['deleteNotification', 'DELETE'],
    ])

    const receiveCall = calls[3]
    const deleteCall = calls[4]
    expect(receiveCall?.url).toContain('receiveTimeout=20')
    expect(
      receiveCall?.headers['Content-Type'] ?? receiveCall?.headers['content-type'],
    ).toBeUndefined()
    expect(deleteCall?.url.endsWith('/42')).toBe(true)
    expect(
      deleteCall?.headers['Content-Type'] ?? deleteCall?.headers['content-type'],
    ).toBeUndefined()
    expect(JSON.parse(calls[1]?.body ?? '{}')).toEqual({ phoneNumber: Number(PHONE_A) })
    expect(JSON.parse(calls[2]?.body ?? '{}')).toEqual({ chatId: '10000000', message: 'Привет' })
  })

  it('treats empty and JSON null receive bodies as idle', async () => {
    const api = client()

    installMockFetch(() => emptyResponse())
    await expect(api.receiveNotification()).resolves.toEqual({ kind: 'idle' })

    installMockFetch(() => jsonResponse(null))
    await expect(api.receiveNotification()).resolves.toEqual({ kind: 'idle' })
  })

  it('distinguishes a negative CheckAccount from an invalid positive response', async () => {
    const api = client()

    installMockFetch(() => jsonResponse({ exist: false, chatId: null }))
    await expect(api.checkAccount(PHONE_A)).resolves.toEqual({ exist: false })

    installMockFetch(() => jsonResponse({ exist: true }))
    await expect(api.checkAccount(PHONE_A)).rejects.toEqual({ kind: 'invalidResponse' })
  })

  it('requires a valid provider ID for an accepted send', async () => {
    const api = client()

    installMockFetch(() => jsonResponse({ idMessage: '  MSG-1' }))
    await expect(api.sendMessage({ chatId: '10000000', message: 'Привет' })).rejects.toEqual({
      kind: 'invalidResponse',
    })

    installMockFetch(() => jsonResponse({ idMessage: 12 }))
    await expect(api.sendMessage({ chatId: '10000000', message: 'Привет' })).rejects.toEqual({
      kind: 'invalidResponse',
    })
  })

  it('rejects blank messages before sending', async () => {
    const api = client()
    installMockFetch((call) => unexpectedFetch(call))
    await expect(api.sendMessage({ chatId: '10000000', message: '   ' })).rejects.toEqual({
      kind: 'invalidInput',
    })
  })

  it.each([
    {
      name: 'HTTP',
      handler: () => jsonResponse({ message: 'RAW_ERROR_DETAIL_MARKER' }, 500),
      expected: { kind: 'http', status: 500 },
    },
    {
      name: 'network',
      handler: () => {
        throw new TypeError(`Failed to fetch ${FAKE_CREDENTIALS.apiTokenInstance}`)
      },
      expected: { kind: 'network' },
    },
    {
      name: 'malformed',
      handler: () => jsonResponse('{'),
      expected: { kind: 'invalidResponse' },
    },
  ])('maps $name errors without leaking credentials', async ({ handler, expected }) => {
    const api = client()
    installMockFetch(handler)

    await expect(api.getStateInstance()).rejects.toEqual(expected)
    try {
      await api.getStateInstance()
    } catch (error) {
      expect(containsMarker(error, CREDENTIAL_MARKERS)).toBe(false)
    }
  })

  it('maps abort errors without leaking request details', async () => {
    const api = client()
    const controller = new AbortController()
    installMockFetch((call) => pendingUntilAbort(call.signal))

    const pending = api.getStateInstance(controller.signal)
    controller.abort()
    await expect(pending).rejects.toEqual({ kind: 'aborted' })

    try {
      await pending
    } catch (error) {
      expect(containsMarker(error, CREDENTIAL_MARKERS)).toBe(false)
    }
  })

  it('keeps credentials and raw URLs out of Redux state and captured actions', async () => {
    const { store, captured } = createTestStore()

    try {
      installMockFetch((call) => {
        if (readMethodName(call.url) === 'getStateInstance') {
          return jsonResponse({ message: 'RAW_ERROR_DETAIL_MARKER' }, 401)
        }
        unexpectedFetch(call)
      })

      await store.dispatch(connect(FAKE_CREDENTIALS))

      expect(captured.some((action) => connectionStarted.match(action))).toBe(true)
      expect(captured.some((action) => connectionFailed.match(action))).toBe(true)
      expect(
        captured.some((action) => greenApi.endpoints.getStateInstance.matchPending(action)),
      ).toBe(true)
      expect(
        captured.some((action) => greenApi.endpoints.getStateInstance.matchRejected(action)),
      ).toBe(true)
      expect(store.getState().session.status).toBe('disconnected')
      expect(containsMarker(store.getState(), CREDENTIAL_MARKERS)).toBe(false)
      expect(containsMarker(captured, CREDENTIAL_MARKERS)).toBe(false)
    } finally {
      cleanupTestStore(store)
    }
  })
})
