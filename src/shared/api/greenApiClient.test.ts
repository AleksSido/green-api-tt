import { afterEach, describe, expect, it, vi } from 'vitest'
import { connect } from '@/app/store/connectionThunks'
import { connectionFailed, connectionStarted } from '@/features/connection/model/sessionSlice'
import {
  delayedHeadersThenStalledBody,
  deferred,
  emptyResponse,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  stalledBodyUntilAbort,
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

const METHOD_BUDGETS = [
  {
    methodName: 'getStateInstance',
    timeoutMs: 15_000,
    invoke: (api: ReturnType<typeof client>, signal?: AbortSignal) => api.getStateInstance(signal),
  },
  {
    methodName: 'checkAccount',
    timeoutMs: 15_000,
    invoke: (api: ReturnType<typeof client>, signal?: AbortSignal) =>
      api.checkAccount(PHONE_A, signal),
  },
  {
    methodName: 'sendMessage',
    timeoutMs: 20_000,
    invoke: (api: ReturnType<typeof client>, signal?: AbortSignal) =>
      api.sendMessage({ chatId: '10000000', message: 'Привет' }, signal),
  },
  {
    methodName: 'receiveNotification',
    timeoutMs: 35_000,
    invoke: (api: ReturnType<typeof client>, signal?: AbortSignal) =>
      api.receiveNotification(signal),
  },
  {
    methodName: 'deleteNotification',
    timeoutMs: 15_000,
    invoke: (api: ReturnType<typeof client>, signal?: AbortSignal) =>
      api.deleteNotification(42, signal),
  },
] as const

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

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

  it('normalizes a valid receipt with a missing or null body as malformed', async () => {
    const api = client()

    installMockFetch(() => jsonResponse({ receiptId: 17 }))
    await expect(api.receiveNotification()).resolves.toEqual({
      kind: 'notification',
      receiptId: 17,
      notification: { kind: 'malformed' },
    })

    installMockFetch(() => jsonResponse({ receiptId: 18, body: null }))
    await expect(api.receiveNotification()).resolves.toEqual({
      kind: 'notification',
      receiptId: 18,
      notification: { kind: 'malformed' },
    })
  })

  it.each([
    { receiptId: '17', body: { typeWebhook: 'outgoingMessageStatus' } },
    { receiptId: -1, body: { typeWebhook: 'outgoingMessageStatus' } },
    { body: { typeWebhook: 'outgoingMessageStatus' } },
    { receiptId: 17.5, body: { typeWebhook: 'outgoingMessageStatus' } },
  ])('rejects an unsafe or missing receipt %#', async (payload) => {
    const api = client()
    installMockFetch(() => jsonResponse(payload))
    await expect(api.receiveNotification()).rejects.toEqual({ kind: 'invalidResponse' })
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

  describe('request deadlines', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it.each(METHOD_BUDGETS)(
      'aborts $methodName at the $timeoutMs ms budget',
      async ({ methodName, timeoutMs, invoke }) => {
        vi.useFakeTimers()
        const api = client()
        const calls = installMockFetch((call) => {
          if (readMethodName(call.url) === methodName) {
            return pendingUntilAbort(call.signal)
          }
          unexpectedFetch(call)
        })

        const pending = invoke(api)
        let settled = false
        void pending.then(
          () => {
            settled = true
          },
          () => {
            settled = true
          },
        )

        try {
          await flushMicrotasks()
          expect(calls).toHaveLength(1)
          expect(calls[0]?.signal?.aborted).toBe(false)

          await vi.advanceTimersByTimeAsync(timeoutMs - 1)
          expect(settled).toBe(false)
          expect(calls[0]?.signal?.aborted).toBe(false)

          const assertion = expect(pending).rejects.toEqual({ kind: 'timeout' })
          await vi.advanceTimersByTimeAsync(1)
          await assertion
          expect(calls[0]?.signal?.aborted).toBe(true)
        } finally {
          await vi.runOnlyPendingTimersAsync()
          await pending.catch(() => undefined)
        }
      },
    )

    it('uses the original budget when the body stalls after headers', async () => {
      vi.useFakeTimers()
      const api = client()
      const headersReady = deferred<void>()
      const calls = installMockFetch((call) =>
        delayedHeadersThenStalledBody(call.signal, headersReady.promise),
      )

      const pending = api.getStateInstance()
      let settled = false
      void pending.then(
        () => {
          settled = true
        },
        () => {
          settled = true
        },
      )

      try {
        await flushMicrotasks()
        await vi.advanceTimersByTimeAsync(14_000)
        headersReady.resolve()
        await flushMicrotasks()
        expect(settled).toBe(false)
        expect(calls[0]?.signal?.aborted).toBe(false)

        await vi.advanceTimersByTimeAsync(999)
        expect(settled).toBe(false)
        expect(calls[0]?.signal?.aborted).toBe(false)

        const assertion = expect(pending).rejects.toEqual({ kind: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await assertion
        expect(calls[0]?.signal?.aborted).toBe(true)
      } finally {
        headersReady.resolve()
        await vi.runOnlyPendingTimersAsync()
        await pending.catch(() => undefined)
      }
    })

    it('times out a body that stalls immediately after headers', async () => {
      vi.useFakeTimers()
      const api = client()
      const calls = installMockFetch((call) => stalledBodyUntilAbort(call.signal))
      const pending = api.getStateInstance()

      try {
        await flushMicrotasks()
        await vi.advanceTimersByTimeAsync(14_999)
        expect(calls[0]?.signal?.aborted).toBe(false)

        const assertion = expect(pending).rejects.toEqual({ kind: 'timeout' })
        await vi.advanceTimersByTimeAsync(1)
        await assertion
      } finally {
        await vi.runOnlyPendingTimersAsync()
        await pending.catch(() => undefined)
      }
    })

    it('does not start Fetch when the caller signal is already aborted', async () => {
      const api = client()
      const controller = new AbortController()
      controller.abort()
      const calls = installMockFetch((call) => unexpectedFetch(call))

      await expect(api.getStateInstance(controller.signal)).rejects.toEqual({ kind: 'aborted' })
      expect(calls).toHaveLength(0)
    })

    it('keeps caller cancellation distinct from timeout and preserves the first cause', async () => {
      vi.useFakeTimers()
      const api = client()
      installMockFetch((call) => pendingUntilAbort(call.signal))

      const cancelled = new AbortController()
      const cancelledPending = api.getStateInstance(cancelled.signal)
      try {
        await flushMicrotasks()
        cancelled.abort()
        await expect(cancelledPending).rejects.toEqual({ kind: 'aborted' })
        await vi.advanceTimersByTimeAsync(15_000)
      } finally {
        await cancelledPending.catch(() => undefined)
      }

      const timedOut = new AbortController()
      const timeoutPending = api.getStateInstance(timedOut.signal)
      try {
        await flushMicrotasks()
        const assertion = expect(timeoutPending).rejects.toEqual({ kind: 'timeout' })
        await vi.advanceTimersByTimeAsync(15_000)
        timedOut.abort()
        await assertion
      } finally {
        await timeoutPending.catch(() => undefined)
        await vi.runOnlyPendingTimersAsync()
      }
    })

    it('clears timers and listeners after success so a later abort cannot fire', async () => {
      vi.useFakeTimers()
      const api = client()
      const controller = new AbortController()
      const addSpy = vi.spyOn(controller.signal, 'addEventListener')
      const removeSpy = vi.spyOn(controller.signal, 'removeEventListener')
      const calls = installMockFetch(() => jsonResponse({ stateInstance: 'authorized' }))

      await expect(api.getStateInstance(controller.signal)).resolves.toEqual({
        stateInstance: 'authorized',
      })
      expect(addSpy).toHaveBeenCalled()
      expect(removeSpy).toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(15_000)
      expect(calls[0]?.signal?.aborted).toBe(false)
      controller.abort()
      expect(calls[0]?.signal?.aborted).toBe(false)
    })
  })
})
