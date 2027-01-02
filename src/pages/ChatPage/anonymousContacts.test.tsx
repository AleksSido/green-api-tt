// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { AppStore } from '@/app/store/store'
import { conversationAdded, incomingTextReceived } from '@/entities/chat/model/chatSlice'
import {
  installMockFetch,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, CHAT_B, PHONE_A } from '@/test/fixtures'
import { renderApp } from '@/test/renderApp'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'

setupDomSuite()

const CHAT_C = '30000000'

let activeStore: AppStore | undefined

function installIdlePolling() {
  installMockFetch((call) => {
    if (readMethodName(call.url) === 'receiveNotification') {
      return pendingUntilAbort(call.signal)
    }
    unexpectedFetch(call)
  })
}

function addAnonymousConversation(
  store: AppStore,
  input: { chatId: string; conversationId: string; messageId: string; text: string },
) {
  store.dispatch(
    incomingTextReceived({
      chatId: input.chatId,
      conversationId: input.conversationId,
      messageId: input.messageId,
      providerMessageId: input.messageId,
      timestamp: 10_000,
      text: input.text,
    }),
  )
}

describe('anonymous contact numbering', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
  })

  it('numbers anonymous contacts by creation position and keeps sidebar and header labels aligned', async () => {
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)
    installIdlePolling()

    addAnonymousConversation(store, {
      chatId: CHAT_A,
      conversationId: 'anon-1',
      messageId: 'in-anon-1',
      text: 'первое анонимное',
    })
    store.dispatch(conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_A, username: 'Анна' }))
    addAnonymousConversation(store, {
      chatId: CHAT_C,
      conversationId: 'anon-3',
      messageId: 'in-anon-3',
      text: 'второе анонимное',
    })

    const { user } = renderApp({ store, initialEntries: ['/chat'] })
    const sidebar = await screen.findByRole('navigation', { name: 'Список чатов' })

    expect(within(sidebar).getByText('Контакт №1')).toBeInTheDocument()
    expect(within(sidebar).getByText('Анна')).toBeInTheDocument()
    expect(within(sidebar).getByText('Контакт №3')).toBeInTheDocument()
    expect(within(sidebar).queryByText('Контакт №2')).not.toBeInTheDocument()
    expect(within(sidebar).getByText('К1')).toBeInTheDocument()
    expect(within(sidebar).getByText('АН')).toBeInTheDocument()
    expect(within(sidebar).getByText('К3')).toBeInTheDocument()
    expect(within(sidebar).queryByText(CHAT_A)).not.toBeInTheDocument()
    expect(within(sidebar).queryByText('anon-1')).not.toBeInTheDocument()

    await user.click(within(sidebar).getByRole('link', { name: /Контакт №1/ }))
    const firstConversation = await screen.findByRole('region', { name: 'Диалог' })
    expect(
      within(firstConversation).getByRole('heading', { name: 'Контакт №1' }),
    ).toBeInTheDocument()
    expect(within(firstConversation).getByText('К1')).toBeInTheDocument()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'anon-1',
        messageId: 'in-anon-1b',
        providerMessageId: 'in-anon-1b',
        timestamp: 11_000,
        text: 'ещё одно сообщение',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_C,
        conversationId: 'anon-3',
        messageId: 'in-anon-3b',
        providerMessageId: 'in-anon-3b',
        timestamp: 12_000,
        text: 'имя появилось',
        username: 'Мария',
      }),
    )

    expect(await within(sidebar).findByText('Мария')).toBeInTheDocument()
    expect(within(sidebar).getByText('Контакт №1')).toBeInTheDocument()
    expect(within(sidebar).queryByText('Контакт №3')).not.toBeInTheDocument()
    expect(within(sidebar).getByText('К1')).toBeInTheDocument()
    expect(within(sidebar).getByText('МА')).toBeInTheDocument()
    expect(
      within(firstConversation).getByRole('heading', { name: 'Контакт №1' }),
    ).toBeInTheDocument()
    expect(within(firstConversation).getByText('К1')).toBeInTheDocument()

    await user.click(within(sidebar).getByRole('link', { name: /Мария/ }))
    const enrichedConversation = await screen.findByRole('region', { name: 'Диалог' })
    expect(within(enrichedConversation).getByRole('heading', { name: 'Мария' })).toBeInTheDocument()
    expect(within(enrichedConversation).getByText('МА')).toBeInTheDocument()
    expect(store.getState().chat.conversations.map((item) => item.id)).toEqual([
      'anon-1',
      store.getState().chat.conversations[1]?.id,
      'anon-3',
    ])
  })
})
