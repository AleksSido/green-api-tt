// @vitest-environment jsdom
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { disconnect } from '@/app/store/connectionThunks'
import type { AppStore } from '@/app/store/store'
import { conversationAdded } from '@/entities/chat/model/chatSlice'
import {
  abortableResponse,
  deferred,
  emptyResponse,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  readReceiptId,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, CHAT_B, PHONE_A, PHONE_B, textNotification } from '@/test/fixtures'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'

setupDomSuite()

let activeStore: AppStore | undefined

function malformedNotification(receiptId: number, chatId = CHAT_A) {
  return {
    receiptId,
    body: {
      typeWebhook: 'incomingMessageReceived',
      timestamp: 1763115112,
      idMessage: `bad-${receiptId}`,
      senderData: { chatId, chatType: 'user' },
      messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
      instanceData: { marker: 'RAW_NOTIFICATION_BODY_MARKER' },
    },
  }
}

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

async function settleScheduledWork() {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => {
    window.setTimeout(resolve, 0)
  })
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

describe('notification recovery UI', () => {
  afterEach(() => {
    cleanup()
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
  })

  it('offers skip only after the same malformed receipt repeats and keeps cancel safe', async () => {
    const { store, first } = await createConnectedConversations()
    let receiveCalls = 0
    let deleteCalls = 0
    let currentReceipt = 301

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse(malformedNotification(currentReceipt))
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        unexpectedFetch(call)
      }
      unexpectedFetch(call)
    })

    const user = userEvent.setup()
    renderAuthenticatedApp(store, first.id)

    expect(
      await screen.findAllByText(
        'Не удалось обработать уведомление. Получение сообщений приостановлено.',
      ),
    ).not.toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Пропустить уведомление' })).not.toBeInTheDocument()
    expect(screen.queryByText('RAW_NOTIFICATION_BODY_MARKER')).not.toBeInTheDocument()
    expect(screen.queryByText('301')).not.toBeInTheDocument()
    expect(deleteCalls).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(
      await screen.findAllByText(
        'Это уведомление снова не удалось обработать. Оно блокирует получение следующих сообщений.',
      ),
    ).not.toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Пропустить уведомление' })).toBeInTheDocument()
    expect(deleteCalls).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Пропустить уведомление' }))
    const dialog = await screen.findByRole('dialog', { name: 'Пропустить уведомление?' })
    expect(dialog).toHaveTextContent(
      'Уведомление будет удалено из очереди GREEN-API. Если оно содержит сообщение, получить его повторно из очереди не получится.',
    )
    expect(screen.getByRole('button', { name: 'Отмена' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Отмена' }))
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Пропустить уведомление?' }),
      ).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Пропустить уведомление' })).toHaveFocus()
    expect(deleteCalls).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Пропустить уведомление' }))
    await screen.findByRole('dialog', { name: 'Пропустить уведомление?' })
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Пропустить уведомление?' }),
      ).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Пропустить уведомление' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeInTheDocument()
    expect(deleteCalls).toBe(0)

    currentReceipt = 302
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(
      await screen.findAllByText(
        'Не удалось обработать уведомление. Получение сообщений приостановлено.',
      ),
    ).not.toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Пропустить уведомление' })).not.toBeInTheDocument()
    expect(receiveCalls).toBeGreaterThanOrEqual(3)
  })

  it('confirms skip once, stores the next reply and keeps polling across chat switches', async () => {
    const { store, first, second } = await createConnectedConversations()
    const deleteHold = deferred<Response>()
    let receiveCalls = 0
    let deleteCalls = 0
    let activeReceives = 0
    let deleteSignal: AbortSignal | undefined
    const deleted: string[] = []
    let skipped = false
    let deliveredReply = false

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        activeReceives += 1
        if (!skipped) {
          activeReceives -= 1
          return jsonResponse(malformedNotification(311))
        }
        if (!deliveredReply) {
          deliveredReply = true
          activeReceives -= 1
          return jsonResponse(
            textNotification({
              receiptId: 312,
              idMessage: 'after-ui-skip',
              text: 'ответ после пропуска',
              chatType: 'user',
            }),
          )
        }
        return pendingUntilAbort(call.signal).finally(() => {
          activeReceives -= 1
        })
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        deleted.push(readReceiptId(call.url) ?? '')
        if (deleted.at(-1) === '311') {
          skipped = true
          deleteSignal = call.signal
          return abortableResponse(call.signal, deleteHold.promise)
        }
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const user = userEvent.setup()
    const view = renderAuthenticatedApp(store, first.id)

    await screen.findByRole('button', { name: 'Повторить' })
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    await screen.findByRole('button', { name: 'Пропустить уведомление' })
    await user.click(screen.getByRole('button', { name: 'Пропустить уведомление' }))
    const dialog = await screen.findByRole('dialog', { name: 'Пропустить уведомление?' })
    const confirmButton = within(dialog).getByRole('button', { name: 'Пропустить уведомление' })
    const receiveCountBeforeConfirmation = receiveCalls
    await user.click(confirmButton)
    await user.click(confirmButton)
    await waitFor(() => {
      expect(deleteCalls).toBe(1)
    })
    expect(deleted).toEqual(['311'])
    expect(receiveCountBeforeConfirmation).toBeGreaterThanOrEqual(2)
    await settleScheduledWork()
    expect(receiveCalls).toBe(receiveCountBeforeConfirmation)
    expect(deleteSignal?.aborted).toBe(false)
    expect(screen.queryByRole('button', { name: 'Повторить' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Пропустить уведомление' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: new RegExp(`\\+${PHONE_B}`) }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: `+${PHONE_B}` })).toBeInTheDocument()
    })
    await settleScheduledWork()
    expect(receiveCalls).toBe(receiveCountBeforeConfirmation)
    expect(deleteCalls).toBe(1)
    expect(deleted).toEqual(['311'])
    expect(deleteSignal?.aborted).toBe(false)
    expect(second.id).not.toBe(first.id)

    deleteHold.resolve(jsonResponse({ result: true }))
    expect(await screen.findByText('ответ после пропуска')).toBeInTheDocument()
    await waitFor(() => {
      expect(deleted).toEqual(['311', '312'])
    })
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)

    view.unmount()
    await waitFor(() => {
      expect(activeReceives).toBe(0)
    })
  })

  it('does not delete after a stale confirmation or disconnect during recovery', async () => {
    const { store, first } = await createConnectedConversations()
    const deleteHold = deferred<Response>()
    let deleteCalls = 0
    let receiveCalls = 0

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse(malformedNotification(321))
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        return abortableResponse(call.signal, deleteHold.promise)
      }
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const user = userEvent.setup()
    renderAuthenticatedApp(store, first.id)

    await screen.findByRole('button', { name: 'Повторить' })
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    await user.click(await screen.findByRole('button', { name: 'Пропустить уведомление' }))
    await screen.findByRole('dialog', { name: 'Пропустить уведомление?' })

    store.dispatch(disconnect())
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Пропустить уведомление?' }),
      ).not.toBeInTheDocument()
    })
    expect(deleteCalls).toBe(0)

    cleanup()
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
    const conversation = store.getState().chat.conversations[0]
    if (!conversation) {
      throw new Error('Expected a conversation after reconnect')
    }

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse(malformedNotification(321))
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        return abortableResponse(call.signal, deleteHold.promise)
      }
      unexpectedFetch(call)
    })

    renderAuthenticatedApp(store, conversation.id)
    await screen.findByRole('button', { name: 'Повторить' })
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    await user.click(await screen.findByRole('button', { name: 'Пропустить уведомление' }))
    const dialog = await screen.findByRole('dialog', { name: 'Пропустить уведомление?' })
    await user.click(within(dialog).getByRole('button', { name: 'Пропустить уведомление' }))
    await waitFor(() => {
      expect(deleteCalls).toBe(1)
    })

    store.dispatch(disconnect())
    deleteHold.resolve(jsonResponse({ result: true }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'GREEN-API Chat' })).toBeInTheDocument()
    })
    expect(receiveCalls).toBeGreaterThanOrEqual(2)
  })

  it('clears skip eligibility after idle progress or a transient receive failure', async () => {
    const { store, first } = await createConnectedConversations()
    let receiveCalls = 0
    let deleteCalls = 0

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        if (receiveCalls === 1) {
          return jsonResponse(malformedNotification(331))
        }
        if (receiveCalls === 2) {
          throw new TypeError('Failed to fetch')
        }
        if (receiveCalls === 3) {
          return jsonResponse(malformedNotification(331))
        }
        return emptyResponse()
      }
      if (methodName === 'deleteNotification') {
        deleteCalls += 1
        unexpectedFetch(call)
      }
      unexpectedFetch(call)
    })

    const user = userEvent.setup()
    renderAuthenticatedApp(store, first.id)

    await screen.findByRole('button', { name: 'Повторить' })
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(
      await screen.findAllByText('Не удалось получить входящие сообщения. Повторная попытка...'),
    ).not.toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Пропустить уведомление' })).not.toBeInTheDocument()

    await waitFor(
      () => {
        expect(receiveCalls).toBeGreaterThanOrEqual(3)
      },
      { timeout: 3000 },
    )
    expect(
      await screen.findAllByText(
        'Не удалось обработать уведомление. Получение сообщений приостановлено.',
      ),
    ).not.toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Пропустить уведомление' })).not.toBeInTheDocument()
    expect(deleteCalls).toBe(0)
  })
})
