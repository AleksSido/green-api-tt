import { afterEach, describe, expect, it, vi } from 'vitest'
import { disconnect } from '@/app/store/connectionThunks'
import type { AppStore } from '@/app/store/store'
import { conversationAdded } from '@/entities/chat/model/chatSlice'
import {
  abortableResponse,
  abortError,
  deferred,
  emptyResponse,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  readReceiptId,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, PHONE_A, SHORT_POLLING_TIMINGS, textNotification } from '@/test/fixtures'
import { startPollingLoop, stopPollingLoop } from '@/test/polling'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'

const BACKOFF_TIMINGS = {
  minIdleGapMs: 20,
  initialBackoffMs: 20,
  maxBackoffMs: 80,
  reconcileDelayMs: 15,
  maxConsecutiveFailures: 5,
}

let activeStore: AppStore | undefined

async function waitFor(predicate: () => boolean, message: string): Promise<void> {
  // vi.waitFor advances fake timers, which would hide reconcile and backoff boundaries.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) {
      return
    }

    await Promise.resolve()
  }

  throw new Error(message)
}

async function expectNoRequestBeforeDelay(
  readCount: () => number,
  previousCount: number,
  delayMs: number,
): Promise<void> {
  await vi.advanceTimersByTimeAsync(delayMs - 1)
  expect(readCount()).toBe(previousCount)
  await vi.advanceTimersByTimeAsync(1)
}

describe('runNotificationPollingLoop', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('never deletes idle responses and stores a message before acknowledging it', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    const receiptId = 314
    const providerMessageId = 'provider-in-9'
    const deleteHold = deferred<Response>()
    let receiveCalls = 0
    let deleteCalls = 0
    let deleteSnapshot:
      | {
          method: string
          url: string
          conversationExists: boolean
          messages: Array<{
            direction: string
            providerMessageId?: string
            text: string
          }>
        }
      | undefined

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return emptyResponse()
        }
        return jsonResponse(
          textNotification({
            receiptId,
            idMessage: providerMessageId,
            text: 'ответ',
            chatType: 'user',
          }),
        )
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        const conversation = store
          .getState()
          .chat.conversations.find((item) => item.chatId === CHAT_A)
        deleteSnapshot = {
          method: call.method,
          url: call.url,
          conversationExists: Boolean(conversation),
          messages:
            conversation?.messages.map((message) => ({
              direction: message.direction,
              providerMessageId: message.providerMessageId,
              text: message.text,
            })) ?? [],
        }
        return abortableResponse(call.signal, deleteHold.promise)
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls >= 1, 'idle receive did not start')
      expect(deleteCalls).toBe(0)
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.minIdleGapMs)
      await waitFor(() => deleteCalls === 1, 'acknowledgement did not start')

      expect(deleteSnapshot?.method).toBe('DELETE')
      expect(readReceiptId(deleteSnapshot?.url ?? '')).toBe(String(receiptId))
      expect(readReceiptId(deleteSnapshot?.url ?? '')).not.toBe(providerMessageId)
      expect(deleteSnapshot?.conversationExists).toBe(true)
      expect(deleteSnapshot?.messages).toHaveLength(1)
      expect(deleteSnapshot?.messages[0]).toMatchObject({
        direction: 'incoming',
        providerMessageId,
        text: 'ответ',
      })
      expect(deleteCalls).toBe(1)

      deleteHold.resolve(jsonResponse({ result: true }))
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('acknowledges ignored events and pauses malformed text without deletion', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    const deleted: string[] = []
    let receiveCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse({
            receiptId: 21,
            body: { typeWebhook: 'outgoingMessageStatus', status: 'delivered' },
          })
        }
        return jsonResponse({
          receiptId: 22,
          body: {
            typeWebhook: 'incomingMessageReceived',
            timestamp: 1763115112,
            idMessage: 'bad-1',
            senderData: { chatId: CHAT_A, chatType: 'user' },
            messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
          },
        })
      }
      if (methodName === 'deleteNotification') {
        deleted.push(readReceiptId(call.url) ?? '')
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(
        () => statuses.some((status) => status.kind === 'recoverable'),
        'malformed text did not pause',
      )
      await loop
      expect(deleted).toEqual(['21'])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(0)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('does not overlap receive while DELETE is pending', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    const deleteHold = deferred<Response>()
    let receiveCalls = 0
    let deleteCalls = 0

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 31,
              idMessage: 'ack-1',
              text: 'нужно подтвердить',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        return abortableResponse(call.signal, deleteHold.promise)
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => deleteCalls === 1, 'first DELETE did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.minIdleGapMs)
      expect(receiveCalls).toBe(1)

      deleteHold.resolve(jsonResponse({ result: true }))
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('retries a transient DELETE failure without duplicating the message', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    let deleteCalls = 0
    const deleted: string[] = []

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 41,
              idMessage: 'ack-2',
              text: 'повтор DELETE',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        if (deleteCalls === 1) {
          throw new TypeError('Failed to fetch')
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => deleteCalls === 1, 'DELETE did not fail')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleteCalls >= 2, 'DELETE was not retried')
      expect(deleted).toEqual(['41', '41'])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('reconciles result false for a new receipt or an empty queue', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 51,
              idMessage: 'false-1',
              text: 'повтор из очереди',
              chatType: 'user',
            }),
          )
        }
        if (receiveCalls === 2) {
          return jsonResponse(
            textNotification({
              receiptId: 52,
              idMessage: 'false-1',
              text: 'повтор из очереди',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        const receiptId = readReceiptId(call.url) ?? ''
        deleted.push(receiptId)
        if (receiptId === '51') {
          return jsonResponse({ result: false })
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => deleted.includes('51'), 'first acknowledgement did not run')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.reconcileDelayMs)
      await waitFor(() => deleted.includes('52'), 'reconcile did not acknowledge the next receipt')
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('backs off when the same unresolved receipt repeats and then pauses', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    const receiptId = 61
    const providerMessageId = 'repeat-provider-7'
    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse(
          textNotification({
            receiptId,
            idMessage: providerMessageId,
            text: 'повтор квитанции',
            chatType: 'user',
          }),
        )
      }
      if (methodName === 'deleteNotification') {
        deleted.push(readReceiptId(call.url) ?? '')
        return jsonResponse({ result: false })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store, { timings: BACKOFF_TIMINGS })
    try {
      await waitFor(() => deleted.length >= 1, 'first false DELETE did not run')
      await Promise.resolve()
      expect(receiveCalls).toBe(1)
      expect(deleted).toEqual([String(receiptId)])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)

      const backoffByAttempt = [20, 40, 80, 80]
      for (const [index, backoffMs] of backoffByAttempt.entries()) {
        const receiveBeforeReconcile = receiveCalls
        const retryingBefore = statuses.filter((status) => status.kind === 'retrying').length
        await expectNoRequestBeforeDelay(
          () => receiveCalls,
          receiveBeforeReconcile,
          BACKOFF_TIMINGS.reconcileDelayMs,
        )
        await waitFor(
          () => receiveCalls === receiveBeforeReconcile + 1,
          `reconcile receive ${index + 1} did not start`,
        )
        await waitFor(
          () =>
            statuses.filter((status) => status.kind === 'retrying').length === retryingBefore + 1,
          `repeated receipt ${index + 1} did not enter retry`,
        )
        expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)

        const deleteBeforeBackoff = deleted.length
        await expectNoRequestBeforeDelay(() => deleted.length, deleteBeforeBackoff, backoffMs)
        await waitFor(
          () => deleted.length === deleteBeforeBackoff + 1,
          `backoff retry ${index + 1} did not acknowledge`,
        )
        await Promise.resolve()
        expect(deleted.at(-1)).toBe(String(receiptId))
        expect(deleted.at(-1)).not.toBe(providerMessageId)
      }

      const receiveBeforeFinalReconcile = receiveCalls
      await expectNoRequestBeforeDelay(
        () => receiveCalls,
        receiveBeforeFinalReconcile,
        BACKOFF_TIMINGS.reconcileDelayMs,
      )
      await waitFor(
        () => statuses.some((status) => status.kind === 'paused'),
        'repeated receipt did not pause',
      )
      await loop

      const paused = statuses.find((status) => status.kind === 'paused')
      expect(paused).toMatchObject({
        kind: 'paused',
        canRetry: true,
        message: 'Получение сообщений приостановлено.',
      })
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
      expect(deleted).toHaveLength(5)
      expect(receiveCalls).toBe(6)

      const receiveAfterPause = receiveCalls
      const deleteAfterPause = deleted.length
      await vi.advanceTimersByTimeAsync(
        BACKOFF_TIMINGS.maxBackoffMs + BACKOFF_TIMINGS.reconcileDelayMs,
      )
      expect(receiveCalls).toBe(receiveAfterPause)
      expect(deleted).toHaveLength(deleteAfterPause)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('advances the queue when result false is followed by an empty receive', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 71,
              idMessage: 'empty-1',
              text: 'очередь опустела',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        return jsonResponse({ result: false })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls >= 1, 'first receive did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.reconcileDelayMs)
      await waitFor(() => receiveCalls >= 2, 'reconcile receive did not start')
      expect(statuses.some((status) => status.kind === 'paused')).toBe(false)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it.each(['receive', 'delete', 'backoff'] as const)(
    'cancels during %s and ignores stale results in a new session',
    async (phase) => {
      vi.useFakeTimers()
      const { store } = createTestStore()
      activeStore = store
      await connectSession(store)
      store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

      const pending = deferred<Response>()
      let activeSignal: AbortSignal | undefined
      let receiveCalls = 0
      let deleteCalls = 0

      installMockFetch((call) => {
        const methodName = readMethodName(call.url)
        if (methodName === 'receiveNotification') {
          receiveCalls += 1
          if (phase === 'receive' || (phase === 'backoff' && receiveCalls === 1)) {
            if (phase === 'backoff') {
              throw new TypeError('Failed to fetch')
            }
            activeSignal = call.signal
            return abortableResponse(call.signal, pending.promise)
          }
          return emptyResponse()
        }
        if (methodName === 'deleteNotification') {
          deleteCalls += 1
          if (phase === 'delete') {
            activeSignal = call.signal
            return pendingUntilAbort(call.signal)
          }
          return jsonResponse({ result: true })
        }
        if (methodName === 'getStateInstance') {
          return jsonResponse({ stateInstance: 'authorized' })
        }
        unexpectedFetch(call)
      })

      if (phase === 'delete') {
        installMockFetch((call) => {
          const methodName = readMethodName(call.url)
          if (methodName === 'receiveNotification') {
            receiveCalls += 1
            return jsonResponse(
              textNotification({
                receiptId: 81,
                idMessage: 'cancel-1',
                text: 'отмена',
                chatType: 'user',
              }),
            )
          }
          if (methodName === 'deleteNotification') {
            deleteCalls += 1
            activeSignal = call.signal
            return abortableResponse(call.signal, pending.promise)
          }
          unexpectedFetch(call)
        })
      }

      const firstAttempt = store.getState().session.attemptId
      const { controller, loop } = startPollingLoop(store)

      try {
        if (phase === 'receive') {
          await waitFor(() => receiveCalls === 1, 'receive did not start')
        } else if (phase === 'delete') {
          await waitFor(() => deleteCalls === 1, 'DELETE did not start')
        } else {
          await waitFor(() => receiveCalls === 1, 'failing receive did not start')
        }

        store.dispatch(disconnect())
        controller.abort()
        if (phase !== 'backoff') {
          expect(activeSignal?.aborted).toBe(true)
        }
        pending.resolve(
          jsonResponse(
            textNotification({
              receiptId: 82,
              idMessage: 'stale-1',
              text: 'чужая сессия',
              chatType: 'user',
            }),
          ),
        )
        await loop

        const receiveCallsAfterAbort = receiveCalls
        await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.maxBackoffMs)
        expect(receiveCalls).toBe(receiveCallsAfterAbort)

        await connectSession(store)
        expect(store.getState().session.attemptId).not.toBe(firstAttempt)
        expect(store.getState().chat.conversations).toHaveLength(0)
      } finally {
        await stopPollingLoop(controller, loop)
        store.dispatch(disconnect())
      }
    },
  )

  it('backs off after a receive timeout and then recovers', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    let deleteCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return pendingUntilAbort(call.signal)
        }
        if (receiveCalls === 2) {
          return jsonResponse(
            textNotification({
              receiptId: 91,
              idMessage: 'timeout-recover-1',
              text: 'после таймаута',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls === 1, 'receive did not start')
      await vi.advanceTimersByTimeAsync(34_999)
      expect(receiveCalls).toBe(1)
      expect(deleteCalls).toBe(0)

      await vi.advanceTimersByTimeAsync(1)
      await waitFor(
        () => statuses.some((status) => status.kind === 'retrying'),
        'receive timeout did not back off',
      )
      expect(deleteCalls).toBe(0)

      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleteCalls === 1, 'recovered receive was not acknowledged')
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
      expect(store.getState().chat.conversations[0]?.messages[0]?.text).toBe('после таймаута')
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('does not delete after a normal idle receive', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let receiveCalls = 0
    let deleteCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        unexpectedFetch(call)
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls >= 1, 'idle receive did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.minIdleGapMs)
      await waitFor(() => receiveCalls >= 2, 'idle polling did not continue')
      expect(deleteCalls).toBe(0)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('retries a timed-out DELETE for the same receipt without duplicating the message', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    let deleteCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 101,
              idMessage: 'delete-timeout-1',
              text: 'повтор после DELETE',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        if (deleteCalls === 1) {
          return pendingUntilAbort(call.signal)
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => deleteCalls === 1, 'DELETE did not start')
      await vi.advanceTimersByTimeAsync(14_999)
      expect(deleteCalls).toBe(1)

      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleteCalls === 2, 'timed-out DELETE was not retried')
      expect(deleted).toEqual(['101', '101'])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('reconciles a false DELETE after a timed-out acknowledgement', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 111,
              idMessage: 'false-timeout-1',
              text: 'сверка после таймаута',
              chatType: 'user',
            }),
          )
        }
        if (receiveCalls === 2) {
          return jsonResponse(
            textNotification({
              receiptId: 112,
              idMessage: 'false-timeout-1',
              text: 'сверка после таймаута',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        const receiptId = readReceiptId(call.url) ?? ''
        deleted.push(receiptId)
        if (receiptId === '111' && deleted.filter((id) => id === '111').length === 1) {
          return pendingUntilAbort(call.signal)
        }
        if (receiptId === '111') {
          return jsonResponse({ result: false })
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store)
    try {
      await waitFor(() => deleted.includes('111'), 'first DELETE did not start')
      await vi.advanceTimersByTimeAsync(15_000)
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(
        () => deleted.filter((id) => id === '111').length === 2,
        'timed-out DELETE was not retried',
      )
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.reconcileDelayMs)
      await waitFor(() => deleted.includes('112'), 'false result did not reconcile')
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('cancels during timeout recovery without applying a later result', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const firstAttempt = store.getState().session.attemptId
    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls === 1, 'receive did not start')
      await vi.advanceTimersByTimeAsync(35_000)
      await waitFor(
        () => statuses.some((status) => status.kind === 'retrying'),
        'receive timeout did not enter recovery',
      )

      store.dispatch(disconnect())
      controller.abort()
      await loop

      const receiveAfterAbort = receiveCalls
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.maxBackoffMs)
      expect(receiveCalls).toBe(receiveAfterAbort)

      await connectSession(store)
      expect(store.getState().session.attemptId).not.toBe(firstAttempt)
      expect(store.getState().chat.conversations).toHaveLength(0)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('deletes only a confirmed skip receipt and then stores the next valid reply', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    const deleteHold = deferred<Response>()
    let receiveCalls = 0
    let deleteCalls = 0
    const deleted: string[] = []

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 202,
              idMessage: 'after-skip-1',
              text: 'после пропуска',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        if (deleted.at(-1) === '201') {
          return abortableResponse(call.signal, deleteHold.promise)
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store, { confirmedSkipReceiptId: 201 })
    try {
      await waitFor(() => deleteCalls === 1, 'confirmed DELETE did not start')
      expect(receiveCalls).toBe(0)
      expect(deleted).toEqual(['201'])

      deleteHold.resolve(jsonResponse({ result: true }))
      await waitFor(() => deleted.includes('202'), 'next reply was not acknowledged')
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
      expect(store.getState().chat.conversations[0]?.messages[0]?.text).toBe('после пропуска')
      expect(deleted).toEqual(['201', '202'])
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('retries a timed-out confirmed DELETE for the same receipt only', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let deleteCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        if (deleteCalls === 1) {
          return pendingUntilAbort(call.signal)
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store, { confirmedSkipReceiptId: 211 })
    try {
      await waitFor(() => deleteCalls === 1, 'confirmed DELETE did not start')
      await vi.advanceTimersByTimeAsync(14_999)
      expect(deleteCalls).toBe(1)
      await vi.advanceTimersByTimeAsync(1)
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleteCalls === 2, 'timed-out confirmed DELETE was not retried')
      expect(deleted).toEqual(['211', '211'])
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('reconciles a false confirmed DELETE against empty, different and corrected receipts', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return emptyResponse()
        }
        if (receiveCalls === 2) {
          return jsonResponse(
            textNotification({
              receiptId: 222,
              idMessage: 'corrected-1',
              text: 'исправленное',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        const receiptId = readReceiptId(call.url) ?? ''
        deleted.push(receiptId)
        if (receiptId === '221') {
          return jsonResponse({ result: false })
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store, {
      confirmedSkipReceiptId: 221,
    })
    try {
      await waitFor(() => deleted.includes('221'), 'confirmed DELETE did not run')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.reconcileDelayMs)
      await waitFor(() => receiveCalls >= 1, 'reconcile receive did not start')
      expect(deleted).toEqual(['221'])
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.minIdleGapMs)
      await waitFor(() => deleted.includes('222'), 'corrected receipt was not acknowledged')
      expect(store.getState().chat.conversations[0]?.messages[0]?.text).toBe('исправленное')
      expect(statuses.some((status) => status.kind === 'recoverable')).toBe(false)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('does not skip a different malformed receipt with approval for another receipt', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse({
          receiptId: 232,
          body: {
            typeWebhook: 'incomingMessageReceived',
            timestamp: 1763115112,
            idMessage: 'bad-b',
            senderData: { chatId: CHAT_A, chatType: 'user' },
            messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
          },
        })
      }
      if (methodName === 'deleteNotification') {
        deleted.push(readReceiptId(call.url) ?? '')
        return jsonResponse({ result: false })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store, {
      confirmedSkipReceiptId: 231,
    })
    try {
      await waitFor(() => deleted.includes('231'), 'confirmed DELETE did not run')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.reconcileDelayMs)
      await waitFor(
        () => statuses.some((status) => status.kind === 'recoverable'),
        'different malformed receipt did not pause',
      )
      await loop
      expect(deleted).toEqual(['231'])
      expect(receiveCalls).toBe(1)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('bounds reconciliation when the confirmed malformed receipt stays unchanged', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse({
          receiptId: 241,
          body: {
            typeWebhook: 'incomingMessageReceived',
            timestamp: 1763115112,
            idMessage: 'bad-a',
            senderData: { chatId: CHAT_A, chatType: 'user' },
            messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
          },
        })
      }
      if (methodName === 'deleteNotification') {
        deleted.push(readReceiptId(call.url) ?? '')
        return jsonResponse({ result: false })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store, {
      timings: BACKOFF_TIMINGS,
      confirmedSkipReceiptId: 241,
    })
    try {
      await waitFor(() => deleted.length >= 1, 'confirmed DELETE did not run')
      const backoffByAttempt = [20, 40, 80, 80]
      for (const backoffMs of backoffByAttempt) {
        const receiveBefore = receiveCalls
        await expectNoRequestBeforeDelay(
          () => receiveCalls,
          receiveBefore,
          BACKOFF_TIMINGS.reconcileDelayMs,
        )
        await waitFor(() => receiveCalls === receiveBefore + 1, 'reconcile receive did not start')
        const deleteBefore = deleted.length
        await expectNoRequestBeforeDelay(() => deleted.length, deleteBefore, backoffMs)
        await waitFor(() => deleted.length === deleteBefore + 1, 'reconcile DELETE did not retry')
      }

      await expectNoRequestBeforeDelay(
        () => receiveCalls,
        receiveCalls,
        BACKOFF_TIMINGS.reconcileDelayMs,
      )
      await waitFor(
        () => statuses.some((status) => status.kind === 'paused'),
        'unchanged malformed receipt did not exhaust recovery',
      )
      await loop
      expect(deleted.every((receiptId) => receiptId === '241')).toBe(true)
      expect(statuses.at(-1)).toMatchObject({
        kind: 'paused',
        canRetry: true,
        message: 'Получение сообщений приостановлено.',
      })
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('cancels a confirmed DELETE on disconnect and ignores a late success', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const pending = deferred<Response>()
    let deleteCalls = 0
    let receiveCalls = 0
    let activeSignal: AbortSignal | undefined
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        activeSignal = call.signal
        return abortableResponse(call.signal, pending.promise)
      }
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const { controller, loop } = startPollingLoop(store, { confirmedSkipReceiptId: 251 })
    try {
      await waitFor(() => deleteCalls === 1, 'confirmed DELETE did not start')
      store.dispatch(disconnect())
      controller.abort()
      expect(activeSignal?.aborted).toBe(true)
      pending.resolve(jsonResponse({ result: true }))
      await loop
      expect(receiveCalls).toBe(0)
      await connectSession(store)
      expect(store.getState().chat.conversations).toHaveLength(0)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('retries an unexpected receive abort and then recovers without duplicating work', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    let deleteCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          throw abortError()
        }
        if (receiveCalls === 2) {
          return jsonResponse(
            textNotification({
              receiptId: 261,
              idMessage: 'receive-abort-1',
              text: 'после отмены receive',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls === 1, 'aborted receive did not start')
      await waitFor(
        () => statuses.some((status) => status.kind === 'retrying'),
        'unexpected receive abort did not back off',
      )
      expect(deleteCalls).toBe(0)

      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleteCalls === 1, 'recovered receive was not acknowledged')
      expect(deleted).toEqual(['261'])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
      expect(store.getState().chat.conversations[0]?.messages[0]?.text).toBe('после отмены receive')
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('retries an unexpected DELETE abort for the same receipt before advancing', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    let deleteCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(
            textNotification({
              receiptId: 271,
              idMessage: 'delete-abort-1',
              text: 'повтор после DELETE abort',
              chatType: 'user',
            }),
          )
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        if (deleteCalls === 1) {
          throw abortError()
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => deleteCalls === 1, 'DELETE did not abort')
      await waitFor(
        () => statuses.some((status) => status.kind === 'retrying'),
        'unexpected DELETE abort did not back off',
      )
      expect(receiveCalls).toBe(1)
      expect(deleted).toEqual(['271'])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleteCalls === 2, 'aborted DELETE was not retried')
      expect(deleted).toEqual(['271', '271'])
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('pauses after repeated unexpected receive aborts and stays retryable', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let receiveCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        throw abortError()
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls === 1, 'first aborted receive did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => receiveCalls === 2, 'second aborted receive did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs * 2)
      await waitFor(
        () => statuses.some((status) => status.kind === 'paused'),
        'repeated receive aborts did not pause',
      )
      await loop

      expect(receiveCalls).toBe(SHORT_POLLING_TIMINGS.maxConsecutiveFailures)
      expect(statuses.at(-1)).toMatchObject({
        kind: 'paused',
        canRetry: true,
        message: 'Получение сообщений приостановлено.',
      })

      const receiveAfterPause = receiveCalls
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.maxBackoffMs)
      expect(receiveCalls).toBe(receiveAfterPause)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('pauses after repeated unexpected DELETE aborts without dropping the pending receipt', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    const deleted: string[] = []
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse(
          textNotification({
            receiptId: 281,
            idMessage: 'delete-abort-pause-1',
            text: 'ожидает подтверждения',
            chatType: 'user',
          }),
        )
      }
      if (methodName === 'deleteNotification') {
        deleted.push(readReceiptId(call.url) ?? '')
        throw abortError()
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => deleted.length === 1, 'first aborted DELETE did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs)
      await waitFor(() => deleted.length === 2, 'second aborted DELETE did not start')
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.initialBackoffMs * 2)
      await waitFor(
        () => statuses.some((status) => status.kind === 'paused'),
        'repeated DELETE aborts did not pause',
      )
      await loop

      expect(deleted).toEqual(['281', '281', '281'])
      expect(receiveCalls).toBe(1)
      expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
      expect(statuses.at(-1)).toMatchObject({
        kind: 'paused',
        canRetry: true,
      })
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('stops after an unexpected abort when the session is replaced and ignores later work', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    let receiveCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        throw abortError()
      }
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const firstAttempt = store.getState().session.attemptId
    const { controller, loop, statuses } = startPollingLoop(store)
    try {
      await waitFor(() => receiveCalls === 1, 'aborted receive did not start')
      await waitFor(
        () => statuses.some((status) => status.kind === 'retrying'),
        'unexpected abort did not enter recovery',
      )

      store.dispatch(disconnect())
      controller.abort()
      await loop

      const receiveAfterAbort = receiveCalls
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.maxBackoffMs)
      expect(receiveCalls).toBe(receiveAfterAbort)

      await connectSession(store)
      expect(store.getState().session.attemptId).not.toBe(firstAttempt)
      expect(store.getState().chat.conversations).toHaveLength(0)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })

  it('pauses on an unexpected AbortError in the outer loop while the session stays current', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let receiveCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return emptyResponse()
      }
      unexpectedFetch(call)
    })

    const { controller, loop, statuses } = startPollingLoop(store, {
      onStatus: (status) => {
        if (status.kind === 'ok') {
          throw abortError()
        }
      },
    })
    try {
      await waitFor(() => receiveCalls >= 1, 'idle receive did not start')
      await waitFor(
        () => statuses.some((status) => status.kind === 'paused'),
        'outer AbortError did not pause the current run',
      )
      await loop
      expect(statuses.at(-1)).toMatchObject({
        kind: 'paused',
        canRetry: true,
        message: 'Получение сообщений приостановлено.',
      })

      const receiveAfterPause = receiveCalls
      await vi.advanceTimersByTimeAsync(SHORT_POLLING_TIMINGS.maxBackoffMs)
      expect(receiveCalls).toBe(receiveAfterPause)
    } finally {
      await stopPollingLoop(controller, loop)
      store.dispatch(disconnect())
    }
  })
})
