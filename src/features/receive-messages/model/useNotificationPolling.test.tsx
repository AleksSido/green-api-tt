// @vitest-environment jsdom
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import type { AppStore } from '@/app/store/store'
import { conversationAdded } from '@/entities/chat/model/chatSlice'
import {
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, CHAT_B, PHONE_A, PHONE_B } from '@/test/fixtures'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'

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
