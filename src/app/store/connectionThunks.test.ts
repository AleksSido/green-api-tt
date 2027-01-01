import { afterEach, describe, expect, it, vi } from 'vitest'
import { connect, disconnect } from '@/app/store/connectionThunks'
import type { AppStore } from '@/app/store/store'
import { selectConnectionErrorMessage } from '@/features/connection/model/sessionSlice'
import {
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CREDENTIAL_MARKERS, FAKE_CREDENTIALS } from '@/test/fixtures'
import { containsMarker } from '@/test/hygiene'
import { cleanupTestStore, createTestStore } from '@/test/store'

let activeStore: AppStore | undefined

describe('connectionThunks', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('releases a timed-out login and allows a later successful connection', async () => {
    vi.useFakeTimers()
    const { store, clientManager, captured } = createTestStore()
    activeStore = store
    let stateCalls = 0

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'getStateInstance') {
        stateCalls += 1
        if (stateCalls === 1) {
          return pendingUntilAbort(call.signal)
        }
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const firstAttempt = store.dispatch(connect(FAKE_CREDENTIALS))
    try {
      await Promise.resolve()
      expect(store.getState().session.status).toBe('connecting')

      await vi.advanceTimersByTimeAsync(14_999)
      expect(store.getState().session.status).toBe('connecting')

      await vi.advanceTimersByTimeAsync(1)
      await firstAttempt

      expect(store.getState().session.status).toBe('disconnected')
      expect(store.getState().session.error).toBe('timeout')
      expect(selectConnectionErrorMessage(store.getState())).toBe(
        'Время ожидания ответа истекло. Повторите попытку.',
      )
      expect(clientManager.getClient()).toBeNull()
      expect(containsMarker(store.getState(), CREDENTIAL_MARKERS)).toBe(false)
      expect(containsMarker(captured, CREDENTIAL_MARKERS)).toBe(false)

      await store.dispatch(connect(FAKE_CREDENTIALS))
      expect(store.getState().session.status).toBe('connected')
      expect(store.getState().session.error).toBeNull()
    } finally {
      await firstAttempt.catch(() => undefined)
    }
  })

  it('ignores a late timeout after disconnect and uses distinct reconnect attempt IDs', async () => {
    vi.useFakeTimers()
    const { store, clientManager } = createTestStore()
    activeStore = store

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'getStateInstance') {
        return pendingUntilAbort(call.signal)
      }
      unexpectedFetch(call)
    })

    const firstConnect = store.dispatch(connect(FAKE_CREDENTIALS))
    try {
      await Promise.resolve()
      const firstAttemptId = store.getState().session.attemptId
      expect(firstAttemptId).toEqual(expect.any(String))
      expect(firstAttemptId).not.toBe('')

      store.dispatch(disconnect())
      await vi.advanceTimersByTimeAsync(15_000)
      await firstConnect

      expect(store.getState().session.status).toBe('disconnected')
      expect(store.getState().session.error).toBeNull()
      expect(clientManager.getClient()).toBeNull()

      installMockFetch((call) => {
        if (readMethodName(call.url) === 'getStateInstance') {
          return jsonResponse({ stateInstance: 'authorized' })
        }
        unexpectedFetch(call)
      })

      await store.dispatch(connect(FAKE_CREDENTIALS))
      const secondAttemptId = store.getState().session.attemptId
      expect(store.getState().session.status).toBe('connected')
      expect(secondAttemptId).toEqual(expect.any(String))
      expect(secondAttemptId).not.toBe(firstAttemptId)

      store.dispatch(disconnect())
      await store.dispatch(connect(FAKE_CREDENTIALS))
      expect(store.getState().session.attemptId).not.toBe(secondAttemptId)
    } finally {
      await firstConnect.catch(() => undefined)
    }
  })
})
