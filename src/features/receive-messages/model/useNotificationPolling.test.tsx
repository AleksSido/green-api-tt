// @vitest-environment jsdom
import { StrictMode, type ReactNode } from 'react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router'
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { connect, disconnect } from '@/app/store/connectionThunks'
import type { AppStore } from '@/app/store/store'
import { conversationAdded } from '@/entities/chat/model/chatSlice'
import {
  abortableResponse,
  deferred,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  readReceiptId,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, CHAT_B, OTHER_CREDENTIALS, PHONE_A, PHONE_B } from '@/test/fixtures'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'
import { useNotificationPolling } from './useNotificationPolling'

setupDomSuite()

let activeStore: AppStore | undefined

function renderAuthenticatedApp(store: AppStore, conversationId: string) {
  return render(
    <StrictMode>
      <Provider store={store}>
        <MemoryRouter initialEntries={[`/chat/${conversationId}`]}>
          <AppRoutes />
        </MemoryRouter>
      </Provider>
    </StrictMode>,
  )
}

async function createConnectedConversations() {
  const context = createTestStore()
  activeStore = context.store
  await connectSession(context.store)
  context.store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
  context.store.dispatch(conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_B }))
  const [first, second] = context.store.getState().chat.conversations
  if (!first || !second) {
    throw new Error('Expected two conversations')
  }

  return { store: context.store, first, second }
}

describe('useNotificationPolling', () => {
  afterEach(() => {
    cleanup()
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
  })

  it('keeps an active receive request alive while switching conversations under StrictMode', async () => {
    const { store, first, second } = await createConnectedConversations()
    let activeReceives = 0
    let maxActiveReceives = 0
    let receiveCalls = 0
    let activeRequest:
      | {
          id: number
          signal: AbortSignal | undefined
        }
      | undefined

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        const requestId = receiveCalls
        activeReceives += 1
        maxActiveReceives = Math.max(maxActiveReceives, activeReceives)
        activeRequest = { id: requestId, signal: call.signal }
        return pendingUntilAbort(call.signal).finally(() => {
          activeReceives -= 1
          if (activeRequest?.id === requestId) {
            activeRequest = undefined
          }
        })
      }
      unexpectedFetch(call)
    })

    const user = userEvent.setup()
    const view = renderAuthenticatedApp(store, first.id)

    await waitFor(() => {
      expect(receiveCalls).toBeGreaterThanOrEqual(1)
      expect(activeReceives).toBe(1)
    })

    const startedRequestCount = receiveCalls
    const startedRequest = activeRequest
    expect(startedRequest?.signal).toBeDefined()
    expect(startedRequest?.signal?.aborted).toBe(false)
    expect(screen.getByRole('heading', { name: `+${PHONE_A}` })).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: new RegExp(`\\+${PHONE_B}`) }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: `+${PHONE_B}` })).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: new RegExp(`\\+${PHONE_B}`) })).toHaveAttribute(
      'aria-current',
      'page',
    )

    expect(receiveCalls).toBe(startedRequestCount)
    expect(activeReceives).toBe(1)
    expect(activeRequest?.id).toBe(startedRequest?.id)
    expect(activeRequest?.signal).toBe(startedRequest?.signal)
    expect(startedRequest?.signal?.aborted).toBe(false)
    expect(maxActiveReceives).toBe(1)
    expect(second.id).not.toBe(first.id)

    view.unmount()
    await waitFor(() => {
      expect(startedRequest?.signal?.aborted).toBe(true)
      expect(activeReceives).toBe(0)
    })
  })

  it('pauses on a malformed notification and recovers with a single consumer after retry', async () => {
    const { store, first } = await createConnectedConversations()
    let activeReceives = 0
    let maxActiveReceives = 0
    let receiveCalls = 0
    let deleteCalls = 0
    let pauseNext = true

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        activeReceives += 1
        maxActiveReceives = Math.max(maxActiveReceives, activeReceives)
        if (pauseNext) {
          pauseNext = false
          activeReceives -= 1
          return jsonResponse({
            receiptId: 91,
            body: {
              typeWebhook: 'incomingMessageReceived',
              timestamp: 1763115112,
              idMessage: 'bad-hook',
              senderData: { chatId: CHAT_A, chatType: 'user' },
              messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
            },
          })
        }

        return pendingUntilAbort(call.signal).finally(() => {
          activeReceives -= 1
        })
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        unexpectedFetch(call)
      }
      unexpectedFetch(call)
    })

    const user = userEvent.setup()
    const view = renderAuthenticatedApp(store, first.id)

    expect(await screen.findByRole('button', { name: 'Повторить' })).toBeInTheDocument()
    expect(deleteCalls).toBe(0)
    expect(receiveCalls).toBeGreaterThanOrEqual(1)
    expect(activeReceives).toBe(0)
    expect(maxActiveReceives).toBeLessThanOrEqual(1)

    const pausedReceiveCount = receiveCalls
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument()
    expect(receiveCalls).toBe(pausedReceiveCount)

    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    await waitFor(() => {
      expect(receiveCalls).toBe(pausedReceiveCount + 1)
      expect(activeReceives).toBe(1)
    })
    expect(screen.queryByRole('button', { name: 'Повторить' })).not.toBeInTheDocument()
    expect(maxActiveReceives).toBe(1)
    expect(deleteCalls).toBe(0)

    view.unmount()
    await waitFor(() => {
      expect(activeReceives).toBe(0)
    })
  })
})

describe('notification confirmation authorization', () => {
  afterEach(() => {
    cleanup()
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('invalidates a cancelled confirmation so a stale callback cannot delete', async () => {
    const receiptId = 401
    const { store, hook, deleteCalls } = await renderEligiblePolling(receiptId)
    const captured = openAndCapture(hook)

    act(() => {
      hook.result.current.cancelSkipConfirmation()
    })
    expect(hook.result.current.confirmation).toBeNull()

    act(() => {
      captured.confirm(captured.target)
    })
    await settleScheduledWork()

    expect(deleteCalls()).toBe(0)
    expect(hook.result.current.status).toMatchObject({ kind: 'recoverable', canSkip: true })

    const reopened = openAndCapture(hook)
    expect(reopened.target.receiptId).toBe(receiptId)
    expect(reopened.target.operationId).not.toBe(captured.target.operationId)
    expect(store.getState().session.status).toBe('connected')
  })

  it('invalidates authorization when cancel and a stale callback share one update cycle', async () => {
    const { hook, deleteCalls } = await renderEligiblePolling(402)
    const captured = openAndCapture(hook)

    act(() => {
      hook.result.current.cancelSkipConfirmation()
      captured.confirm(captured.target)
    })
    await settleScheduledWork()

    expect(deleteCalls()).toBe(0)
    expect(hook.result.current.confirmation).toBeNull()
    expect(hook.result.current.status).toMatchObject({ kind: 'recoverable', canSkip: true })
  })

  it('keeps a reopened confirmation usable after a stale callback from the previous dialog', async () => {
    const receiptId = 403
    const deleteHold = deferred<Response>()
    const { hook, deleteCalls, deleted } = await renderEligiblePolling(receiptId, {
      holdDelete: deleteHold,
    })
    const confirmationA = openAndCapture(hook)

    act(() => {
      hook.result.current.cancelSkipConfirmation()
    })

    const confirmationB = openAndCapture(hook)
    expect(confirmationB.target.operationId).not.toBe(confirmationA.target.operationId)
    expect(confirmationB.target.receiptId).toBe(receiptId)

    act(() => {
      confirmationA.confirm(confirmationA.target)
    })
    await settleScheduledWork()

    expect(deleteCalls()).toBe(0)
    expect(hook.result.current.confirmation).toEqual(confirmationB.target)

    act(() => {
      confirmationB.confirm(confirmationB.target)
    })
    await waitFor(() => {
      expect(deleteCalls()).toBe(1)
    })
    expect(deleted()).toEqual([String(receiptId)])

    deleteHold.resolve(jsonResponse({ result: true }))
    await waitFor(() => {
      expect(hook.result.current.status.kind).toBe('ok')
    })
  })

  it('treats confirmation as single-use even if the callback is invoked twice', async () => {
    const receiptId = 404
    const deleteHold = deferred<Response>()
    const { hook, deleteCalls, deleted, receiveCalls } = await renderEligiblePolling(receiptId, {
      holdDelete: deleteHold,
    })
    const captured = openAndCapture(hook)

    act(() => {
      captured.confirm(captured.target)
      captured.confirm(captured.target)
    })
    await waitFor(() => {
      expect(deleteCalls()).toBe(1)
    })
    await settleScheduledWork()
    expect(deleted()).toEqual([String(receiptId)])
    const receiveCountWhileDeleting = receiveCalls()

    deleteHold.resolve(jsonResponse({ result: true }))
    await waitFor(() => {
      expect(receiveCalls()).toBeGreaterThan(receiveCountWhileDeleting)
    })

    act(() => {
      captured.confirm(captured.target)
    })
    await settleScheduledWork()
    expect(deleteCalls()).toBe(1)
    expect(deleted()).toEqual([String(receiptId)])
  })

  it('rejects a confirmation captured in a previous session', async () => {
    const receiptId = 405
    const { store, hook } = await renderEligiblePolling(receiptId)
    const captured = openAndCapture(hook)
    const firstAttemptId = store.getState().session.attemptId
    let deleteCalls = 0

    act(() => {
      store.dispatch(disconnect())
    })
    await waitFor(() => {
      expect(store.getState().session.status).toBe('disconnected')
    })

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'receiveNotification') {
        return jsonResponse(malformedNotification(receiptId))
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        unexpectedFetch(call)
      }
      unexpectedFetch(call)
    })
    await store.dispatch(connect(OTHER_CREDENTIALS))
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
    await waitFor(() => {
      expect(hook.result.current.status).toMatchObject({ kind: 'recoverable', canSkip: false })
    })

    expect(store.getState().session.attemptId).not.toBe(firstAttemptId)
    act(() => {
      captured.confirm(captured.target)
    })
    await settleScheduledWork()

    expect(deleteCalls).toBe(0)
    expect(store.getState().session.status).toBe('connected')
    expect(hook.result.current.status).toMatchObject({ kind: 'recoverable', canSkip: false })

    act(() => {
      hook.result.current.retryPolling()
    })
    await waitFor(() => {
      expect(hook.result.current.status).toMatchObject({ kind: 'recoverable', canSkip: true })
    })
    expect(deleteCalls).toBe(0)
  })

  it('hands a confirmed receipt off once and requires a new confirmation later', async () => {
    const receiptId = 406
    const laterReceiptId = 407
    let skipped = false
    let receiveCalls = 0
    let deleteCalls = 0
    const deleted: string[] = []

    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (!skipped) {
          return jsonResponse(malformedNotification(receiptId))
        }
        return jsonResponse(malformedNotification(laterReceiptId))
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        skipped = true
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const hook = renderPollingHook(store)
    await waitForRecoverable(hook, false)
    act(() => {
      hook.result.current.retryPolling()
    })
    await waitForRecoverable(hook, true)
    const captured = openAndCapture(hook)

    act(() => {
      captured.confirm(captured.target)
    })
    await waitFor(() => {
      expect(deleteCalls).toBe(1)
    })
    expect(deleted).toEqual([String(receiptId)])

    await waitForRecoverable(hook, false)
    const receiveAfterSkip = receiveCalls
    expect(deleteCalls).toBe(1)

    act(() => {
      hook.result.current.retryPolling()
    })
    await waitFor(() => {
      expect(receiveCalls).toBeGreaterThan(receiveAfterSkip)
    })
    await waitForRecoverable(hook, true)
    expect(deleteCalls).toBe(1)
    expect(hook.result.current.confirmation).toBeNull()

    const nextConfirmation = openAndCapture(hook)
    expect(nextConfirmation.target.receiptId).toBe(laterReceiptId)
    expect(nextConfirmation.target.operationId).not.toBe(captured.target.operationId)
  })

  it('does not delete when the session ends before confirmed recovery starts', async () => {
    const { store, hook, deleteCalls } = await renderEligiblePolling(408)
    const captured = openAndCapture(hook)

    act(() => {
      captured.confirm(captured.target)
      store.dispatch(disconnect())
    })
    await settleScheduledWork()

    expect(deleteCalls()).toBe(0)
    expect(store.getState().session.status).toBe('disconnected')
    expect(hook.result.current.confirmation).toBeNull()
  })
})

function malformedNotification(receiptId: number) {
  return {
    receiptId,
    body: {
      typeWebhook: 'incomingMessageReceived',
      timestamp: 1763115112,
      idMessage: `bad-${receiptId}`,
      senderData: { chatId: CHAT_A, chatType: 'user' },
      messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
    },
  }
}

function renderPollingHook(store: AppStore) {
  return renderHook(() => useNotificationPolling(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <StrictMode>
        <Provider store={store}>{children}</Provider>
      </StrictMode>
    ),
  })
}

async function renderEligiblePolling(
  receiptId: number,
  options?: {
    holdDelete?: ReturnType<typeof deferred<Response>>
  },
) {
  const { store } = createTestStore()
  activeStore = store
  await connectSession(store)
  store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

  let receiveCalls = 0
  let deleteCalls = 0
  const deleted: string[] = []
  let skipped = false

  installMockFetch((call) => {
    const methodName = readMethodName(call.url)
    if (methodName === 'receiveNotification') {
      receiveCalls += 1
      if (!skipped) {
        return jsonResponse(malformedNotification(receiptId))
      }
      return pendingUntilAbort(call.signal)
    }
    if (methodName === 'deleteNotification') {
      deleteCalls += 1
      deleted.push(readReceiptId(call.url) ?? '')
      skipped = true
      if (options?.holdDelete) {
        return abortableResponse(call.signal, options.holdDelete.promise)
      }
      return jsonResponse({ result: true })
    }
    if (methodName === 'getStateInstance') {
      return jsonResponse({ stateInstance: 'authorized' })
    }
    unexpectedFetch(call)
  })

  const hook = renderPollingHook(store)
  await waitForRecoverable(hook, false)
  act(() => {
    hook.result.current.retryPolling()
  })
  await waitForRecoverable(hook, true)

  return {
    store,
    hook,
    receiveCalls: () => receiveCalls,
    deleteCalls: () => deleteCalls,
    deleted: () => deleted,
  }
}

function openAndCapture(hook: ReturnType<typeof renderPollingHook>) {
  act(() => {
    hook.result.current.openSkipConfirmation()
  })
  const target = hook.result.current.confirmation
  if (!target) {
    throw new Error('Expected an active skip confirmation')
  }

  return {
    target,
    confirm: hook.result.current.confirmSkipNotification,
  }
}

async function waitForRecoverable(hook: ReturnType<typeof renderPollingHook>, canSkip: boolean) {
  await waitFor(() => {
    expect(hook.result.current.status).toMatchObject({ kind: 'recoverable', canSkip })
  })
}

async function settleScheduledWork() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await new Promise((resolve) => {
      window.setTimeout(resolve, 0)
    })
  })
}
