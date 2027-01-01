import { describe, expect, it } from 'vitest'
import { createTestStore } from '@/test/store'
import { CHAT_A, CHAT_B, PHONE_A } from '@/test/fixtures'
import {
  selectConversationByChatId,
  selectConversationMessages,
  selectConversationPreviewById,
} from './chatSelectors'
import { conversationAdded, draftChanged, incomingTextReceived } from './chatSlice'

describe('chat state', () => {
  it('prevents duplicate conversations by provider chat ID and enriches missing identity', () => {
    const { store } = createTestStore()

    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
    const firstId = store.getState().chat.conversations[0]?.id
    store.dispatch(
      conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна Тестовая' }),
    )

    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(store.getState().chat.conversations[0]?.id).toBe(firstId)
    expect(store.getState().chat.conversations[0]?.username).toBe('Анна Тестовая')
  })

  it('creates an incoming conversation without a phone and keeps drafts isolated', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-b',
        messageId: 'msg-b',
        providerMessageId: 'in-1',
        timestamp: 2000,
        text: 'входящее',
        username: 'Новый контакт',
      }),
    )
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))

    const incoming = selectConversationByChatId(store.getState(), CHAT_B)
    const created = selectConversationByChatId(store.getState(), CHAT_A)
    expect(incoming?.phoneNumber).toBeUndefined()
    expect(created).toBeDefined()

    store.dispatch(draftChanged({ conversationId: incoming!.id, draft: 'черновик B' }))
    store.dispatch(draftChanged({ conversationId: created!.id, draft: 'черновик A' }))

    expect(selectConversationByChatId(store.getState(), CHAT_B)?.draft).toBe('черновик B')
    expect(selectConversationByChatId(store.getState(), CHAT_A)?.draft).toBe('черновик A')
  })

  it('deduplicates by chat and provider ID while preserving distinct messages', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'local-a',
        messageId: 'msg-1',
        providerMessageId: 'same-id',
        timestamp: 3000,
        text: 'одинаковый текст',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'ignored',
        messageId: 'msg-2',
        providerMessageId: 'other-id',
        timestamp: 2000,
        text: 'одинаковый текст',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'ignored',
        messageId: 'msg-3',
        providerMessageId: 'same-id',
        timestamp: 4000,
        text: 'одинаковый текст',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-b',
        messageId: 'msg-4',
        providerMessageId: 'same-id',
        timestamp: 2500,
        text: 'одинаковый текст',
      }),
    )

    const chatA = selectConversationByChatId(store.getState(), CHAT_A)
    const chatB = selectConversationByChatId(store.getState(), CHAT_B)
    const ordered = selectConversationMessages(store.getState(), chatA?.id)

    expect(chatA?.messages).toHaveLength(2)
    expect(chatB?.messages).toHaveLength(1)
    expect(ordered.map((message) => message.providerMessageId)).toEqual(['other-id', 'same-id'])
    expect(selectConversationPreviewById(store.getState(), chatA!.id)?.text).toBe(
      'одинаковый текст',
    )
    expect(selectConversationPreviewById(store.getState(), chatA!.id)?.timestamp).toBe(3000)
  })
})
