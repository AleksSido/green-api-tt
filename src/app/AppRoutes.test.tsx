// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStore } from '@/app/store/store'
import {
  abortableResponse,
  emptyResponse,
  installMockFetch,
  jsonResponse,
  readMethodName,
  readReceiptId,
  unexpectedFetch,
  type FetchCall,
} from '@/test/fetchGuard'
import {
  CHAT_A,
  FAKE_CREDENTIALS,
  OTHER_CREDENTIALS,
  PHONE_A,
  textNotification,
} from '@/test/fixtures'
import { renderApp } from '@/test/renderApp'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, createTestStore } from '@/test/store'

setupDomSuite()

const CLOCK_START_MS = 1_763_115_112_400
const INCOMING_TIMESTAMP_SECONDS = 1_763_115_113
const INCOMING_RECEIPT_ID = 101
const INCOMING_PROVIDER_ID = 'reply-1'
const OUTGOING_TEXT = 'Исходящее <i>сообщение</i>'
const INCOMING_TEXT = 'Ответ <b>как текст</b>'

let activeStore: AppStore | undefined

async function fillCredentials(
  user: ReturnType<typeof renderApp>['user'],
  credentials: { idInstance: string; apiTokenInstance: string },
) {
  await user.type(screen.getByLabelText('ID инстанса'), credentials.idInstance)
  await user.type(screen.getByLabelText('API-токен'), credentials.apiTokenInstance)
  await user.click(screen.getByRole('button', { name: 'Подключиться' }))
}

function createHeldReceiveQueue() {
  const pending: Array<(response: Response) => void> = []

  return {
    hold(call: FetchCall): Promise<Response> {
      return abortableResponse(
        call.signal,
        new Promise<Response>((resolve) => {
          pending.push(resolve)
          call.signal?.addEventListener(
            'abort',
            () => {
              const index = pending.indexOf(resolve)
              if (index >= 0) {
                pending.splice(index, 1)
              }
            },
            { once: true },
          )
        }),
      )
    },
    release(response: Response) {
      const resolve = pending.shift()
      if (!resolve) {
        throw new Error('No pending receiveNotification request')
      }
      resolve(response)
    },
    pendingCount() {
      return pending.length
    },
  }
}

describe('AppRoutes', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('redirects a disconnected user away from the chat page', async () => {
    const { store } = createTestStore()
    activeStore = store
    renderApp({ store, initialEntries: ['/chat'] })

    expect(await screen.findByRole('heading', { name: 'GREEN-API Chat' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Подключиться' })).toBeInTheDocument()
  })

  it('shows a safe error after an unsuccessful connection', async () => {
    const { store } = createTestStore()
    activeStore = store
    installMockFetch((call) => {
      if (readMethodName(call.url) === 'getStateInstance') {
        return jsonResponse({ message: 'RAW_ERROR_DETAIL_MARKER' }, 401)
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store })
    await fillCredentials(user, FAKE_CREDENTIALS)

    expect(await screen.findByRole('alert')).toHaveTextContent('Доступ к API отклонён.')
    expect(screen.queryByText('RAW_ERROR_DETAIL_MARKER')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'GREEN-API Chat' })).toBeInTheDocument()
  })

  it('connects successfully and opens the chat page', async () => {
    const { store } = createTestStore()
    activeStore = store
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'receiveNotification') {
        return emptyResponse()
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store })
    await fillCredentials(user, FAKE_CREDENTIALS)

    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Отключиться' })).toBeInTheDocument()
  })

  it('creates a chat, sends text, shows a reply and isolates the next session', async () => {
    vi.setSystemTime(CLOCK_START_MS)
    const { store } = createTestStore()
    activeStore = store
    const receiveQueue = createHeldReceiveQueue()
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'checkAccount') {
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' })
      }
      if (methodName === 'sendMessage') {
        return jsonResponse({ idMessage: 'OUT-UI-1' })
      }
      if (methodName === 'receiveNotification') {
        return receiveQueue.hold(call)
      }
      if (methodName === 'deleteNotification') {
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store })
    await fillCredentials(user, FAKE_CREDENTIALS)
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(0)
    expect(screen.getByRole('heading', { name: 'Начните общение' })).toBeInTheDocument()

    await waitFor(() => {
      expect(calls.some((call) => readMethodName(call.url) === 'receiveNotification')).toBe(true)
    })
    expect(receiveQueue.pendingCount()).toBe(1)
    expect(store.getState().chat.conversations).toHaveLength(0)

    await user.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    await user.type(screen.getByLabelText('Номер телефона'), '+7 999 000-11-22')
    await user.click(screen.getByRole('button', { name: 'Создать чат' }))

    const composer = await screen.findByLabelText('Текст сообщения')
    const checkAccountCalls = calls.filter((call) => readMethodName(call.url) === 'checkAccount')
    expect(checkAccountCalls).toHaveLength(1)
    expect(JSON.parse(checkAccountCalls[0]?.body ?? '{}')).toEqual({
      phoneNumber: Number(PHONE_A),
    })
    expect(await screen.findByText('Сообщений пока нет')).toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(0)
    expect(screen.queryByText(INCOMING_TEXT)).not.toBeInTheDocument()

    await user.type(composer, OUTGOING_TEXT)
    await user.click(screen.getByRole('button', { name: 'Отправить' }))

    const conversation = await screen.findByRole('region', { name: 'Диалог' })
    expect(await within(conversation).findByText(OUTGOING_TEXT)).toBeInTheDocument()
    const sendCalls = calls.filter((call) => readMethodName(call.url) === 'sendMessage')
    expect(sendCalls).toHaveLength(1)
    expect(JSON.parse(sendCalls[0]?.body ?? '{}')).toEqual({
      chatId: CHAT_A,
      message: OUTGOING_TEXT,
    })
    expect(conversation.querySelector('i')).toBeNull()
    await waitFor(() => {
      expect(store.getState().chat.conversations[0]?.messages[0]?.status).toBe('accepted')
    })
    expect(within(conversation).queryByText('Отправка...')).not.toBeInTheDocument()
    expect(within(conversation).queryByText(INCOMING_TEXT)).not.toBeInTheDocument()
    expect(receiveQueue.pendingCount()).toBe(1)

    vi.setSystemTime(INCOMING_TIMESTAMP_SECONDS * 1000)
    receiveQueue.release(
      jsonResponse(
        textNotification({
          receiptId: INCOMING_RECEIPT_ID,
          chatId: CHAT_A,
          idMessage: INCOMING_PROVIDER_ID,
          text: INCOMING_TEXT,
          timestamp: INCOMING_TIMESTAMP_SECONDS,
          chatType: 'user',
          senderPhoneNumber: PHONE_A,
          senderName: 'Анна Тестовая',
        }),
      ),
    )

    expect(await within(conversation).findByText(INCOMING_TEXT)).toBeInTheDocument()
    expect(conversation.querySelector('b')).toBeNull()
    expect(within(conversation).getAllByText(OUTGOING_TEXT)).toHaveLength(1)
    expect(within(conversation).getAllByText(INCOMING_TEXT)).toHaveLength(1)

    const outgoingNode = within(conversation).getByText(OUTGOING_TEXT)
    const incomingNode = within(conversation).getByText(INCOMING_TEXT)
    expect(
      outgoingNode.compareDocumentPosition(incomingNode) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const sidebar = screen.getByRole('navigation', { name: 'Список чатов' })
    expect(await within(sidebar).findByText(INCOMING_TEXT)).toBeInTheDocument()

    await waitFor(() => {
      expect(
        calls.filter((call) => readMethodName(call.url) === 'deleteNotification'),
      ).toHaveLength(1)
    })
    const deleteCalls = calls.filter((call) => readMethodName(call.url) === 'deleteNotification')
    expect(deleteCalls[0]?.method).toBe('DELETE')
    expect(readReceiptId(deleteCalls[0]?.url ?? '')).toBe(String(INCOMING_RECEIPT_ID))
    expect(readReceiptId(deleteCalls[0]?.url ?? '')).not.toBe(INCOMING_PROVIDER_ID)

    await waitFor(() => {
      expect(receiveQueue.pendingCount()).toBe(1)
    })

    await user.type(composer, 'черновик сессии')
    await user.click(screen.getByRole('button', { name: 'Отключиться' }))
    expect(await screen.findByRole('heading', { name: 'GREEN-API Chat' })).toBeInTheDocument()

    await fillCredentials(user, OTHER_CREDENTIALS)
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(screen.queryByText(OUTGOING_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByText(INCOMING_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('черновик сессии')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(store.getState().chat.conversations).toHaveLength(0)
    })
  }, 15_000)

  it('keeps a same-second reply after the outgoing message and shows it in the sidebar', async () => {
    vi.setSystemTime(CLOCK_START_MS)
    const { store } = createTestStore()
    activeStore = store
    const receiveQueue = createHeldReceiveQueue()
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'checkAccount') {
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' })
      }
      if (methodName === 'sendMessage') {
        return jsonResponse({ idMessage: 'OUT-UI-SAME-SECOND' })
      }
      if (methodName === 'receiveNotification') {
        return receiveQueue.hold(call)
      }
      if (methodName === 'deleteNotification') {
        return jsonResponse({ result: true })
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store })
    await fillCredentials(user, FAKE_CREDENTIALS)
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    await waitFor(() => {
      expect(receiveQueue.pendingCount()).toBe(1)
    })

    await user.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    await user.type(screen.getByLabelText('Номер телефона'), '+7 999 000-11-22')
    await user.click(screen.getByRole('button', { name: 'Создать чат' }))

    const composer = await screen.findByLabelText('Текст сообщения')
    await user.type(composer, OUTGOING_TEXT)
    await user.click(screen.getByRole('button', { name: 'Отправить' }))

    const conversation = await screen.findByRole('region', { name: 'Диалог' })
    expect(await within(conversation).findByText(OUTGOING_TEXT)).toBeInTheDocument()
    await waitFor(() => {
      expect(store.getState().chat.conversations[0]?.messages[0]?.status).toBe('accepted')
    })
    expect(store.getState().chat.conversations[0]?.messages[0]?.timestamp).toBe(CLOCK_START_MS)

    receiveQueue.release(
      jsonResponse(
        textNotification({
          receiptId: INCOMING_RECEIPT_ID,
          chatId: CHAT_A,
          idMessage: INCOMING_PROVIDER_ID,
          text: INCOMING_TEXT,
          timestamp: Math.floor(CLOCK_START_MS / 1000),
          chatType: 'user',
          senderPhoneNumber: PHONE_A,
          senderName: 'Анна Тестовая',
        }),
      ),
    )

    expect(await within(conversation).findByText(INCOMING_TEXT)).toBeInTheDocument()
    const outgoingNode = within(conversation).getByText(OUTGOING_TEXT)
    const incomingNode = within(conversation).getByText(INCOMING_TEXT)
    expect(
      outgoingNode.compareDocumentPosition(incomingNode) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()

    const sidebar = screen.getByRole('navigation', { name: 'Список чатов' })
    expect(await within(sidebar).findByText(INCOMING_TEXT)).toBeInTheDocument()
    expect(
      store.getState().chat.conversations[0]?.messages.map((message) => message.timestamp),
    ).toEqual([CLOCK_START_MS, Math.floor(CLOCK_START_MS / 1000) * 1000])
  }, 15_000)
})
