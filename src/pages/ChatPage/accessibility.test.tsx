// @vitest-environment jsdom
import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStore } from '@/app/store/store'
import {
  conversationAdded,
  draftChanged,
  incomingTextReceived,
  outgoingMessageFailed,
  outgoingMessageQueued,
} from '@/entities/chat/model/chatSlice'
import { UNCERTAIN_SEND_MESSAGE, UNCERTAIN_SEND_WARNING } from '@/entities/chat/model/messageStatus'
import {
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, CHAT_B, FAKE_CREDENTIALS, PHONE_A, PHONE_B } from '@/test/fixtures'
import { renderApp } from '@/test/renderApp'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'
import {
  ANNOUNCEMENT_BURST_WINDOW_MS,
  ANNOUNCEMENT_GAP_MS,
  ANNOUNCEMENT_HOLD_MS,
} from './chatAnnouncements'
import { ChatAnnouncer } from './ChatAnnouncer'

setupDomSuite()

let activeStore: AppStore | undefined
const extraStores: AppStore[] = []

function installIdlePolling() {
  installMockFetch((call) => {
    if (readMethodName(call.url) === 'receiveNotification') {
      return pendingUntilAbort(call.signal)
    }
    unexpectedFetch(call)
  })
}

function addIncoming(
  store: AppStore,
  input: {
    chatId: string
    conversationId: string
    messageId: string
    text: string
    username?: string
    phoneNumber?: string
  },
) {
  store.dispatch(
    incomingTextReceived({
      chatId: input.chatId,
      conversationId: input.conversationId,
      messageId: input.messageId,
      providerMessageId: input.messageId,
      timestamp: 10_000,
      text: input.text,
      username: input.username,
      phoneNumber: input.phoneNumber,
    }),
  )
}

async function connectAndRender(initialEntries: string[]) {
  const { store } = createTestStore()
  activeStore = store
  await connectSession(store)
  installIdlePolling()
  const view = renderApp({ store, initialEntries })
  return { store, ...view }
}

async function flushUi() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(0)
  })
}

async function showPendingAnnouncements() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ANNOUNCEMENT_BURST_WINDOW_MS)
  })
}

async function expireAnnouncements() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ANNOUNCEMENT_HOLD_MS + ANNOUNCEMENT_GAP_MS)
  })
}

function politeRegion() {
  return screen.getByRole('status', { name: 'Новые сообщения' })
}

function urgentRegion() {
  return screen.getByRole('alert', { name: 'Ошибки отправки' })
}

describe('messaging accessibility', () => {
  afterEach(() => {
    vi.useRealTimers()
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    for (const store of extraStores) {
      cleanupTestStore(store)
    }
    extraStores.length = 0
  })

  it('exposes incoming and outgoing senders before each message body', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    addIncoming(store, {
      chatId: CHAT_A,
      conversationId: 'anon-1',
      messageId: 'in-1',
      text: 'входящий текст',
    })
    store.dispatch(
      outgoingMessageQueued({
        conversationId: 'anon-1',
        message: {
          id: 'out-1',
          timestamp: 11_000,
          direction: 'outgoing',
          text: 'исходящий текст',
          status: 'accepted',
        },
      }),
    )

    renderApp({ store, initialEntries: ['/chat/anon-1'] })
    const conversation = await screen.findByRole('region', { name: 'Диалог' })
    const incomingBody = within(conversation).getByText('входящий текст')
    const outgoingBody = within(conversation).getByText('исходящий текст')
    const incomingGroup = incomingBody.closest('section')
    const outgoingGroup = outgoingBody.closest('section')

    expect(incomingGroup).toHaveTextContent('Контакт №1')
    expect(outgoingGroup).toHaveTextContent('Вы')
    expect(incomingGroup?.textContent?.indexOf('Контакт №1')).toBeLessThan(
      incomingGroup?.textContent?.indexOf('входящий текст') ?? -1,
    )
    expect(outgoingGroup?.textContent?.indexOf('Вы')).toBeLessThan(
      outgoingGroup?.textContent?.indexOf('исходящий текст') ?? -1,
    )
    expect(incomingGroup).not.toHaveAttribute('aria-label')
    expect(outgoingGroup).not.toHaveAttribute('aria-label')
    expect(within(conversation).getAllByText('входящий текст')).toHaveLength(1)
    expect(within(conversation).queryByText('anon-1')).not.toBeInTheDocument()
    expect(within(conversation).queryByText(CHAT_A)).not.toBeInTheDocument()
  })

  it('keeps initial history and conversation switches silent, then announces new events', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    store.dispatch(conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_B, username: 'Борис' }))
    const [first, second] = store.getState().chat.conversations
    addIncoming(store, {
      chatId: CHAT_A,
      conversationId: first!.id,
      messageId: 'hist-1',
      text: 'старое сообщение',
      username: 'Анна',
      phoneNumber: PHONE_A,
    })

    renderApp({ store, initialEntries: [`/chat/${first!.id}`] })
    await flushUi()
    const polite = politeRegion()
    expect(screen.getAllByText('старое сообщение').length).toBeGreaterThan(0)
    expect(polite).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()

    fireEvent.click(screen.getByRole('link', { name: /Борис/ }))
    await flushUi()
    expect(screen.getByRole('heading', { name: 'Борис' })).toBeInTheDocument()
    expect(polite).toBeEmptyDOMElement()

    addIncoming(store, {
      chatId: CHAT_B,
      conversationId: second!.id,
      messageId: 'live-active',
      text: 'активный ответ',
      username: 'Борис',
      phoneNumber: PHONE_B,
    })
    await showPendingAnnouncements()
    expect(polite).toHaveTextContent('Борис: активный ответ')

    addIncoming(store, {
      chatId: CHAT_A,
      conversationId: first!.id,
      messageId: 'live-background',
      text: 'скрытый текст',
      username: 'Анна',
      phoneNumber: PHONE_A,
    })
    await expireAnnouncements()
    await showPendingAnnouncements()
    expect(polite).toHaveTextContent('Новое сообщение от Анна')
    expect(polite).not.toHaveTextContent('скрытый текст')
  })

  it('announces identical consecutive messages and ignores duplicate receipts', async () => {
    vi.useFakeTimers()
    const { store } = await connectAndRender(['/chat'])
    await flushUi()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    const conversationId = store.getState().chat.conversations[0]!.id
    await flushUi()
    fireEvent.click(screen.getByRole('link', { name: /Анна/ }))
    await flushUi()
    const polite = politeRegion()

    addIncoming(store, {
      chatId: CHAT_A,
      conversationId,
      messageId: 'same-1',
      text: 'одинаково',
      username: 'Анна',
    })
    await showPendingAnnouncements()
    expect(polite).toHaveTextContent('Анна: одинаково')

    addIncoming(store, {
      chatId: CHAT_A,
      conversationId,
      messageId: 'same-1',
      text: 'одинаково',
      username: 'Анна',
    })
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    await expireAnnouncements()
    expect(polite).toBeEmptyDOMElement()
    await showPendingAnnouncements()
    expect(polite).toBeEmptyDOMElement()

    addIncoming(store, {
      chatId: CHAT_A,
      conversationId,
      messageId: 'same-2',
      text: 'одинаково',
      username: 'Анна',
    })
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(2)
    await showPendingAnnouncements()
    expect(polite).toHaveTextContent('Анна: одинаково')
  })

  it('announces failed and uncertain sends once without treating acceptance as delivery', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    const conversationId = store.getState().chat.conversations[0]!.id
    renderApp({ store, initialEntries: [`/chat/${conversationId}`] })
    await flushUi()
    const urgent = urgentRegion()
    expect(urgent).toBeEmptyDOMElement()

    store.dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: 'pending-1',
          timestamp: 12_000,
          direction: 'outgoing',
          text: 'черновик отправки',
          status: 'pending',
        },
      }),
    )
    await flushUi()
    expect(screen.getByText('Отправка...')).toBeInTheDocument()
    expect(urgent).toBeEmptyDOMElement()

    store.dispatch(
      outgoingMessageFailed({
        conversationId,
        messageId: 'pending-1',
        status: 'failed',
        error: 'accessDenied',
      }),
    )
    await showPendingAnnouncements()
    expect(urgent).toHaveTextContent('Доступ к API отклонён.')
    expect(screen.getAllByText('Доступ к API отклонён.').length).toBeGreaterThan(0)

    store.dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: 'pending-2',
          timestamp: 13_000,
          direction: 'outgoing',
          text: 'вторая попытка',
          status: 'pending',
        },
      }),
    )
    store.dispatch(
      outgoingMessageFailed({
        conversationId,
        messageId: 'pending-2',
        status: 'uncertain',
        error: 'timeout',
      }),
    )
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(2)
    await expireAnnouncements()
    await showPendingAnnouncements()
    expect(urgent).toHaveTextContent(`${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`)
  })

  it('clears stale live-region text when switching conversations or returning to the list', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    store.dispatch(conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_B, username: 'Борис' }))
    const [first, second] = store.getState().chat.conversations
    renderApp({ store, initialEntries: [`/chat/${first!.id}`] })
    await flushUi()

    addIncoming(store, {
      chatId: CHAT_A,
      conversationId: first!.id,
      messageId: 'live-a',
      text: 'текст из А',
      username: 'Анна',
    })
    store.dispatch(
      outgoingMessageQueued({
        conversationId: first!.id,
        message: {
          id: 'out-a',
          timestamp: 12_000,
          direction: 'outgoing',
          text: 'исходящее А',
          status: 'pending',
        },
      }),
    )
    store.dispatch(
      outgoingMessageFailed({
        conversationId: first!.id,
        messageId: 'out-a',
        status: 'uncertain',
        error: 'timeout',
      }),
    )
    await showPendingAnnouncements()
    expect(politeRegion()).toHaveTextContent('Анна: текст из А')
    expect(urgentRegion()).toHaveTextContent(`${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`)

    fireEvent.click(screen.getByRole('link', { name: /Борис/ }))
    await flushUi()
    expect(screen.getByRole('heading', { name: 'Борис' })).toBeInTheDocument()
    expect(politeRegion()).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()
    await expireAnnouncements()
    await showPendingAnnouncements()
    expect(politeRegion()).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()

    addIncoming(store, {
      chatId: CHAT_B,
      conversationId: second!.id,
      messageId: 'live-b',
      text: 'текст из Б',
      username: 'Борис',
    })
    await showPendingAnnouncements()
    expect(politeRegion()).toHaveTextContent('Борис: текст из Б')

    fireEvent.click(screen.getByRole('link', { name: 'Назад' }))
    await flushUi()
    expect(politeRegion()).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()
    await expireAnnouncements()
    expect(politeRegion()).toBeEmptyDOMElement()

    fireEvent.click(screen.getByRole('link', { name: /Анна/ }))
    await flushUi()
    expect(screen.getByText('текст из А')).toBeInTheDocument()
    expect(
      screen.getByText(`${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`),
    ).toBeInTheDocument()
    expect(politeRegion()).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()
  })

  it('groups a rapid burst and keeps an urgent warning during polite activity', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    store.dispatch(conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_B, username: 'Борис' }))
    const [first, second] = store.getState().chat.conversations
    renderApp({ store, initialEntries: [`/chat/${first!.id}`] })
    await flushUi()
    const composer = screen.getByLabelText('Текст сообщения')
    composer.focus()

    for (const [index, text] of ['один', 'два', 'три', 'четыре', 'пять'].entries()) {
      addIncoming(store, {
        chatId: CHAT_A,
        conversationId: first!.id,
        messageId: `burst-${index + 1}`,
        text,
        username: 'Анна',
      })
    }
    addIncoming(store, {
      chatId: CHAT_B,
      conversationId: second!.id,
      messageId: 'bg-1',
      text: 'секретный фон',
      username: 'Борис',
    })
    store.dispatch(
      outgoingMessageQueued({
        conversationId: first!.id,
        message: {
          id: 'out-burst',
          timestamp: 14_000,
          direction: 'outgoing',
          text: 'не ушло',
          status: 'pending',
        },
      }),
    )
    store.dispatch(
      outgoingMessageFailed({
        conversationId: first!.id,
        messageId: 'out-burst',
        status: 'uncertain',
        error: 'timeout',
      }),
    )
    await showPendingAnnouncements()

    expect(politeRegion()).toHaveTextContent('Анна — 5 новых сообщений Новое сообщение от Борис')
    expect(politeRegion()).not.toHaveTextContent('секретный фон')
    expect(urgentRegion()).toHaveTextContent(`${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`)
    expect(composer).toHaveFocus()
  })

  it('keeps separate stores isolated and seeds each mounted session silently', async () => {
    vi.useFakeTimers()
    const first = createTestStore()
    const second = createTestStore()
    activeStore = first.store
    extraStores.push(second.store)
    await connectSession(first.store)
    await connectSession(second.store)
    installIdlePolling()
    first.store.dispatch(
      conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }),
    )
    second.store.dispatch(
      conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_B, username: 'Борис' }),
    )
    const firstId = first.store.getState().chat.conversations[0]!.id
    const secondId = second.store.getState().chat.conversations[0]!.id
    addIncoming(first.store, {
      chatId: CHAT_A,
      conversationId: firstId,
      messageId: 'hist-a',
      text: 'история А',
      username: 'Анна',
    })

    render(
      <StrictMode>
        <div>
          <Provider store={first.store}>
            <ChatAnnouncer selectedChatId={firstId} />
          </Provider>
          <Provider store={second.store}>
            <ChatAnnouncer selectedChatId={secondId} />
          </Provider>
        </div>
      </StrictMode>,
    )
    await flushUi()

    const politeRegions = screen.getAllByRole('status', { name: 'Новые сообщения' })
    expect(politeRegions).toHaveLength(2)
    expect(politeRegions[0]).toBeEmptyDOMElement()
    expect(politeRegions[1]).toBeEmptyDOMElement()

    addIncoming(first.store, {
      chatId: CHAT_A,
      conversationId: firstId,
      messageId: 'live-a',
      text: 'только А',
      username: 'Анна',
    })
    await showPendingAnnouncements()
    expect(politeRegions[0]).toHaveTextContent('Анна: только А')
    expect(politeRegions[1]).toBeEmptyDOMElement()
  })

  it('releases scheduled announcements on disconnect and stays silent after reconnect', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    const conversationId = store.getState().chat.conversations[0]!.id
    addIncoming(store, {
      chatId: CHAT_A,
      conversationId,
      messageId: 'hist-1',
      text: 'старое сообщение',
      username: 'Анна',
    })
    renderApp({ store, initialEntries: [`/chat/${conversationId}`] })
    await flushUi()

    addIncoming(store, {
      chatId: CHAT_A,
      conversationId,
      messageId: 'live-1',
      text: 'успеет объявиться',
      username: 'Анна',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отключиться' }))
    await flushUi()
    expect(screen.getByLabelText('ID инстанса')).toBeInTheDocument()
    await showPendingAnnouncements()
    await expireAnnouncements()
    expect(screen.queryByRole('status', { name: 'Новые сообщения' })).not.toBeInTheDocument()

    await connectSession(store)
    installIdlePolling()
    await flushUi()
    expect(screen.getByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(politeRegion()).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()
    expect(screen.queryByText('успеет объявиться')).not.toBeInTheDocument()
  })

  it('does not replay announcements after a draft edit or contact rename', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
    const conversationId = store.getState().chat.conversations[0]!.id
    renderApp({ store, initialEntries: [`/chat/${conversationId}`] })
    await flushUi()

    store.dispatch(draftChanged({ conversationId, draft: 'печатаю дальше' }))
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    await showPendingAnnouncements()
    expect(politeRegion()).toBeEmptyDOMElement()
    expect(urgentRegion()).toBeEmptyDOMElement()
    expect(screen.getByRole('heading', { name: 'Анна' })).toBeInTheDocument()
  })

  it('moves focus through connection, conversation, list return, dialog cancel and disconnect', async () => {
    const { store } = createTestStore()
    activeStore = store
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна' })
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store })
    await user.type(screen.getByLabelText('ID инстанса'), FAKE_CREDENTIALS.idInstance)
    await user.type(screen.getByLabelText('API-токен'), FAKE_CREDENTIALS.apiTokenInstance)
    await user.click(screen.getByRole('button', { name: 'Подключиться' }))

    const chatsHeading = await screen.findByRole('heading', { name: 'Чаты' })
    await waitFor(() => {
      expect(chatsHeading).toHaveFocus()
    })

    await user.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    await user.type(screen.getByLabelText('Номер телефона'), `+${PHONE_A}`)
    await user.click(screen.getByRole('button', { name: 'Создать чат' }))
    const conversationHeading = await screen.findByRole('heading', { name: 'Анна' })
    await waitFor(() => {
      expect(conversationHeading).toHaveFocus()
    })
    expect(screen.getByLabelText('Текст сообщения')).not.toHaveFocus()

    await user.click(screen.getByRole('link', { name: 'Назад' }))
    const conversationLink = await screen.findByRole('link', { name: /Анна/ })
    await waitFor(() => {
      expect(conversationLink).toHaveFocus()
    })

    const newChatButton = screen.getAllByRole('button', { name: 'Новый чат' })[0]!
    await user.click(newChatButton)
    expect(await screen.findByRole('heading', { name: 'Новый чат' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Новый чат' })).not.toBeInTheDocument()
    })
    expect(newChatButton).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Отключиться' }))
    const instanceInput = await screen.findByLabelText('ID инстанса')
    await waitFor(() => {
      expect(instanceInput).toHaveFocus()
    })
  })

  it('associates the composer hint and validation error with the textarea', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    const conversationId = store.getState().chat.conversations[0]!.id
    const { user } = renderApp({ store, initialEntries: [`/chat/${conversationId}`] })
    const composer = await screen.findByLabelText('Текст сообщения')
    const hint = screen.getByText(
      'Нажмите Enter, чтобы отправить. Shift+Enter добавляет новую строку.',
    )

    expect(composer).toHaveAttribute('aria-describedby', hint.id)
    expect(composer).toHaveAccessibleDescription(
      'Нажмите Enter, чтобы отправить. Shift+Enter добавляет новую строку.',
    )

    await user.click(composer)
    await user.paste('я'.repeat(4097))
    const error = await screen.findByText('Сообщение не должно превышать 4096 символов.')
    expect(composer.getAttribute('aria-describedby')?.split(' ')).toEqual(
      expect.arrayContaining([hint.id, error.id]),
    )
  })

  it('announces polling interruptions and restores retry focus after a failed recovery', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    const conversationId = store.getState().chat.conversations[0]!.id
    let receiveCalls = 0

    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        receiveCalls += 1
        return jsonResponse({
          receiptId: 501,
          body: {
            typeWebhook: 'incomingMessageReceived',
            timestamp: 1763115112,
            idMessage: 'bad-a11y',
            senderData: { chatId: CHAT_A, chatType: 'user' },
            messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
          },
        })
      }
      if (methodName === 'deleteNotification') {
        unexpectedFetch(call)
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store, initialEntries: [`/chat/${conversationId}`] })
    const pollingStatus = await screen.findByRole('status', {
      name: 'Состояние получения сообщений',
    })
    expect(
      await screen.findAllByText(
        'Не удалось обработать уведомление. Получение сообщений приостановлено.',
      ),
    ).not.toHaveLength(0)
    await waitFor(() => {
      expect(pollingStatus).toHaveTextContent(
        'Не удалось обработать уведомление. Получение сообщений приостановлено.',
      )
    })

    const retry = screen.getByRole('button', { name: 'Повторить' })
    const banner = retry.closest('div')
    expect(banner).not.toHaveAttribute('role', 'status')
    await user.click(retry)
    expect(
      await screen.findAllByText(
        'Это уведомление снова не удалось обработать. Оно блокирует получение следующих сообщений.',
      ),
    ).not.toHaveLength(0)
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Повторить' })).toHaveFocus()
    })

    await user.click(screen.getByRole('button', { name: 'Пропустить уведомление' }))
    await screen.findByRole('dialog', { name: 'Пропустить уведомление?' })
    expect(screen.getByRole('button', { name: 'Отмена' })).toHaveFocus()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Пропустить уведомление?' }),
      ).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Пропустить уведомление' })).toHaveFocus()
    expect(receiveCalls).toBeGreaterThanOrEqual(2)
  })
})
