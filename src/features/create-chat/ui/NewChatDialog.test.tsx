// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStore } from '@/app/store/store'
import { selectConflictedPhoneNumbers } from '@/entities/chat/model/chatSelectors'
import { draftChanged, incomingTextReceived } from '@/entities/chat/model/chatSlice'
import {
  abortableResponse,
  deferred,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
  type FetchCall,
} from '@/test/fetchGuard'
import { CHAT_A, CHAT_B, FAKE_CREDENTIALS, PHONE_A } from '@/test/fixtures'
import { renderApp } from '@/test/renderApp'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'

setupDomSuite()

const IDENTITY_CONFLICT_MESSAGE =
  'Не удалось однозначно определить получателя. Проверьте номер телефона и повторите попытку.'

let activeStore: AppStore | undefined

async function flushUi(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(0)
}

function countCheckAccountCalls(calls: FetchCall[]): number {
  return calls.filter((call) => readMethodName(call.url) === 'checkAccount').length
}

function submitPhoneLookup(phoneNumber = `+${PHONE_A}`) {
  fireEvent.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
  fireEvent.change(screen.getByLabelText('Номер телефона'), {
    target: { value: phoneNumber },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
}

function createIncomingConflictConversation(store: AppStore) {
  store.dispatch(
    incomingTextReceived({
      chatId: CHAT_B,
      conversationId: 'local-other',
      messageId: 'msg-other',
      providerMessageId: 'in-other',
      timestamp: 10_000,
      text: 'чужой чат',
      phoneNumber: PHONE_A,
      username: 'Другой контакт',
    }),
  )
}

describe('NewChatDialog', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('releases a timed-out lookup and allows another attempt', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let lookupCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        if (lookupCalls === 1) {
          return pendingUntilAbort(call.signal)
        }
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна' })
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    await flushUi()
    expect(screen.getByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    await flushUi()
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: `+${PHONE_A}` },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await flushUi()
    expect(lookupCalls).toBe(1)
    expect(screen.getByRole('button', { name: 'Проверка...' })).toBeInTheDocument()

    await vi.advanceTimersByTimeAsync(14_999)
    expect(screen.getByRole('button', { name: 'Проверка...' })).toBeInTheDocument()

    await vi.advanceTimersByTimeAsync(1)
    await flushUi()
    expect(
      screen.getByText('Время ожидания ответа истекло. Повторите попытку.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Создать чат' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await flushUi()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(lookupCalls).toBe(2)
  })

  it('enriches an incoming conversation that appears while lookup is in flight', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const lookup = deferred<Response>()
    let lookupCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        return abortableResponse(call.signal, lookup.promise)
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: `+${PHONE_A}` },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))

    await waitFor(() => {
      expect(lookupCalls).toBe(1)
    })

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'local-incoming',
        messageId: 'msg-in',
        providerMessageId: 'in-1',
        timestamp: 10_000,
        text: 'входящее во время поиска',
        username: 'Входящий контакт',
      }),
    )

    lookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))

    expect(await screen.findByRole('heading', { name: 'Входящий контакт' })).toBeInTheDocument()
    const conversation = await screen.findByRole('region', { name: 'Диалог' })
    expect(await within(conversation).findByText('входящее во время поиска')).toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.id).toBe('local-incoming')
    expect(store.getState().chat.conversations[0]?.phoneNumber).toBe(PHONE_A)
    expect(store.getState().chat.conversations[0]?.username).toBe('Входящий контакт')
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)

    fireEvent.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: `+${PHONE_A}` },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))

    expect(await screen.findByRole('heading', { name: 'Входящий контакт' })).toBeInTheDocument()
    expect(lookupCalls).toBe(1)
    expect(store.getState().chat.conversations).toHaveLength(1)
  })

  it('does not navigate when lookup returns a chat that conflicts with the phone mapping', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const lookup = deferred<Response>()
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        return abortableResponse(call.signal, lookup.promise)
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: `+${PHONE_A}` },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    expect(await screen.findByRole('button', { name: 'Проверка...' })).toBeInTheDocument()

    createIncomingConflictConversation(store)

    lookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))

    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Новый чат' })).toBeInTheDocument()
    expect(screen.getByLabelText('Номер телефона')).toHaveValue(`+${PHONE_A}`)
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.id).toBe('local-other')
    expect(store.getState().chat.conversations[0]?.chatId).toBe(CHAT_B)
    expect(store.getState().chat.conversations[0]?.phoneNumber).toBe(PHONE_A)
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])
    expect(countCheckAccountCalls(calls)).toBe(1)
  })

  it('repeats CheckAccount after a conflict instead of opening the local phone mapping', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const firstLookup = deferred<Response>()
    const secondLookup = deferred<Response>()
    let lookupCalls = 0
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        return abortableResponse(
          call.signal,
          lookupCalls === 1 ? firstLookup.promise : secondLookup.promise,
        )
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    createIncomingConflictConversation(store)
    firstLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))

    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()
    expect(screen.getByLabelText('Номер телефона')).toHaveValue(`+${PHONE_A}`)
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(2)
    })
    expect(screen.getByRole('button', { name: 'Проверка...' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.id).toBe('local-other')

    secondLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))

    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Новый чат' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])
    expect(countCheckAccountCalls(calls)).toBe(2)
  })

  it('keeps conflict protection after the dialog is closed and reopened', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const firstLookup = deferred<Response>()
    const secondLookup = deferred<Response>()
    let lookupCalls = 0
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        return abortableResponse(
          call.signal,
          lookupCalls === 1 ? firstLookup.promise : secondLookup.promise,
        )
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    createIncomingConflictConversation(store)
    firstLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByRole('heading', { name: 'Новый чат' })).not.toBeInTheDocument()
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(2)
    })
    expect(screen.getByRole('heading', { name: 'Новый чат' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()

    secondLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations[0]?.id).toBe('local-other')
    expect(countCheckAccountCalls(calls)).toBe(2)
  })

  it('opens the existing conversation after a fresh lookup confirms the local mapping', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const firstLookup = deferred<Response>()
    const secondLookup = deferred<Response>()
    let lookupCalls = 0
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        return abortableResponse(
          call.signal,
          lookupCalls === 1 ? firstLookup.promise : secondLookup.promise,
        )
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-other',
        messageId: 'msg-other',
        providerMessageId: 'in-other',
        timestamp: 10_000,
        text: 'чужой чат',
        phoneNumber: PHONE_A,
      }),
    )
    store.dispatch(draftChanged({ conversationId: 'local-other', draft: 'черновик B' }))
    firstLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(2)
    })
    secondLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_B, username: 'Контакт B' }))

    expect(await screen.findByRole('heading', { name: 'Контакт B' })).toBeInTheDocument()
    const conversation = await screen.findByRole('region', { name: 'Диалог' })
    expect(await within(conversation).findByText('чужой чат')).toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.id).toBe('local-other')
    expect(store.getState().chat.conversations[0]?.chatId).toBe(CHAT_B)
    expect(store.getState().chat.conversations[0]?.phoneNumber).toBe(PHONE_A)
    expect(store.getState().chat.conversations[0]?.username).toBe('Контакт B')
    expect(store.getState().chat.conversations[0]?.draft).toBe('черновик B')
    expect(store.getState().chat.conversations[0]?.messages).toHaveLength(1)
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([])

    submitPhoneLookup()
    expect(await screen.findByRole('heading', { name: 'Контакт B' })).toBeInTheDocument()
    expect(countCheckAccountCalls(calls)).toBe(2)
    expect(store.getState().chat.conversations).toHaveLength(1)
  })

  it.each([
    {
      name: 'network failure',
      fail: () => {
        throw new TypeError('Failed to fetch')
      },
      message: 'Не удалось выполнить сетевой запрос. Повторите попытку.',
    },
    {
      name: 'negative CheckAccount response',
      fail: () => jsonResponse({ exist: false, chatId: null }),
      message:
        'Не удалось найти пользователя. Проверьте номер. Возможно, поиск ограничен настройками приватности.',
    },
  ] as const)('preserves conflict protection after a $name', async ({ fail, message }) => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const firstLookup = deferred<Response>()
    let lookupCalls = 0
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        if (lookupCalls === 1) {
          return abortableResponse(call.signal, firstLookup.promise)
        }
        if (lookupCalls === 2) {
          return fail()
        }
        return abortableResponse(call.signal, new Promise<Response>(() => undefined))
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    createIncomingConflictConversation(store)
    firstLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(3)
    })
    expect(screen.getByRole('heading', { name: 'Новый чат' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations[0]?.id).toBe('local-other')
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])
  })

  it('preserves conflict protection after a lookup timeout', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const firstLookup = deferred<Response>()
    let lookupCalls = 0
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        if (lookupCalls === 1) {
          return abortableResponse(call.signal, firstLookup.promise)
        }
        return pendingUntilAbort(call.signal)
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    await flushUi()
    expect(screen.getByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await flushUi()
    expect(countCheckAccountCalls(calls)).toBe(1)

    createIncomingConflictConversation(store)
    firstLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    await flushUi()
    expect(screen.getByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()
    expect(countCheckAccountCalls(calls)).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await flushUi()
    expect(countCheckAccountCalls(calls)).toBe(2)
    expect(screen.getByRole('button', { name: 'Проверка...' })).toBeInTheDocument()

    await vi.advanceTimersByTimeAsync(15_000)
    await flushUi()
    expect(
      screen.getByText('Время ожидания ответа истекло. Повторите попытку.'),
    ).toBeInTheDocument()
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await flushUi()
    expect(countCheckAccountCalls(calls)).toBe(3)
    expect(screen.queryByRole('heading', { name: 'Другой контакт' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations[0]?.id).toBe('local-other')
  })

  it('clears conflict information on disconnect and allows lookup in a new session', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const firstLookup = deferred<Response>()
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        return abortableResponse(call.signal, firstLookup.promise)
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    createIncomingConflictConversation(store)
    firstLookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    expect(await screen.findByText(IDENTITY_CONFLICT_MESSAGE)).toBeInTheDocument()
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])

    fireEvent.click(screen.getByRole('button', { name: 'Отключиться' }))
    expect(await screen.findByRole('heading', { name: 'GREEN-API Chat' })).toBeInTheDocument()
    expect(store.getState().chat.conversations).toEqual([])
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([])

    const reconnectCalls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' })
      }
      unexpectedFetch(call)
    })

    await user.type(screen.getByLabelText('ID инстанса'), FAKE_CREDENTIALS.idInstance)
    await user.type(screen.getByLabelText('API-токен'), FAKE_CREDENTIALS.apiTokenInstance)
    await user.click(screen.getByRole('button', { name: 'Подключиться' }))
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(store.getState().chat.conversations).toEqual([])
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([])

    submitPhoneLookup()
    expect(await screen.findByRole('heading', { name: 'Анна Тестовая' })).toBeInTheDocument()
    expect(countCheckAccountCalls(reconnectCalls)).toBe(1)
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.chatId).toBe(CHAT_A)
    expect(store.getState().chat.conversations[0]?.phoneNumber).toBe(PHONE_A)
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([])
  })

  it('ignores a late lookup result after the dialog is cancelled', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const lookup = deferred<Response>()
    let lookupSignal: AbortSignal | undefined
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupSignal = call.signal
        return abortableResponse(call.signal, lookup.promise)
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    const newChatButton = screen.getAllByRole('button', { name: 'Новый чат' })[0]!
    await user.click(newChatButton)
    await user.type(screen.getByLabelText('Номер телефона'), `+${PHONE_A}`)
    await user.click(screen.getByRole('button', { name: 'Создать чат' }))
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    await user.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByRole('heading', { name: 'Новый чат' })).not.toBeInTheDocument()
    expect(lookupSignal?.aborted).toBe(true)
    expect(newChatButton).toHaveFocus()

    lookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: 'Анна Тестовая' })).not.toBeInTheDocument()
    expect(
      screen.queryByText('Не удалось проверить номер. Повторите попытку.'),
    ).not.toBeInTheDocument()
    expect(store.getState().chat.conversations).toHaveLength(0)

    await user.click(newChatButton)
    await user.type(screen.getByLabelText('Номер телефона'), `+${PHONE_A}`)
    await user.click(screen.getByRole('button', { name: 'Создать чат' }))
    expect(await screen.findByRole('heading', { name: 'Анна Тестовая' })).toBeInTheDocument()
    expect(countCheckAccountCalls(calls)).toBe(2)
  })

  it('ignores a late lookup result after disconnect and reconnect', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    const lookup = deferred<Response>()
    const calls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        return abortableResponse(call.signal, lookup.promise)
      }
      unexpectedFetch(call)
    })

    const { user } = renderApp({ store, initialEntries: ['/chat'] })
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    submitPhoneLookup()
    await waitFor(() => {
      expect(countCheckAccountCalls(calls)).toBe(1)
    })

    fireEvent.click(screen.getByRole('button', { name: 'Отключиться' }))
    expect(await screen.findByRole('heading', { name: 'GREEN-API Chat' })).toBeInTheDocument()

    lookup.resolve(jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' }))

    const reconnectCalls = installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна Тестовая' })
      }
      unexpectedFetch(call)
    })

    await user.type(screen.getByLabelText('ID инстанса'), FAKE_CREDENTIALS.idInstance)
    await user.type(screen.getByLabelText('API-токен'), FAKE_CREDENTIALS.apiTokenInstance)
    await user.click(screen.getByRole('button', { name: 'Подключиться' }))
    expect(await screen.findByRole('heading', { name: 'Чаты' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Анна Тестовая' })).not.toBeInTheDocument()
    expect(store.getState().chat.conversations).toEqual([])

    submitPhoneLookup()
    expect(await screen.findByRole('heading', { name: 'Анна Тестовая' })).toBeInTheDocument()
    expect(countCheckAccountCalls(reconnectCalls)).toBe(1)
    expect(store.getState().chat.conversations).toHaveLength(1)
  })
})
