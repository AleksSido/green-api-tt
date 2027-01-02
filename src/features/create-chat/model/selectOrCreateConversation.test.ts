import { describe, expect, it } from 'vitest'
import {
  selectConflictedPhoneNumbers,
  selectConversationByChatId,
  selectConversationsByPhoneNumber,
} from '@/entities/chat/model/chatSelectors'
import {
  conversationAdded,
  draftChanged,
  incomingTextReceived,
  outgoingMessageQueued,
} from '@/entities/chat/model/chatSlice'
import { sessionReset } from '@/shared/session/sessionReset'
import { createTestStore } from '@/test/store'
import { CHAT_A, CHAT_B, PHONE_A, PHONE_B } from '@/test/fixtures'
import {
  selectExistingConversationByPhone,
  selectOrCreateConversation,
} from './selectOrCreateConversation'

describe('selectOrCreateConversation', () => {
  it('enriches an incoming-only conversation after lookup without replacing local identity', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'local-incoming',
        messageId: 'msg-in',
        providerMessageId: 'in-1',
        timestamp: 10_000,
        text: 'входящее без телефона',
        username: 'Входящий контакт',
      }),
    )
    store.dispatch(draftChanged({ conversationId: 'local-incoming', draft: 'черновик входящего' }))
    store.dispatch(
      outgoingMessageQueued({
        conversationId: 'local-incoming',
        message: {
          id: 'out-pending',
          timestamp: 10_400,
          direction: 'outgoing',
          text: 'ожидает',
          status: 'pending',
        },
      }),
    )

    const resolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Анна Тестовая',
      }),
    )

    const conversation = selectConversationByChatId(store.getState(), CHAT_A)
    expect(resolution).toEqual({ kind: 'resolved', conversationId: 'local-incoming' })
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(conversation?.id).toBe('local-incoming')
    expect(conversation?.chatId).toBe(CHAT_A)
    expect(conversation?.phoneNumber).toBe(PHONE_A)
    expect(conversation?.username).toBe('Входящий контакт')
    expect(conversation?.draft).toBe('черновик входящего')
    expect(conversation?.messages.map((message) => message.id)).toEqual(['msg-in', 'out-pending'])
    expect(conversation?.messages[1]?.status).toBe('pending')
    expect(store.dispatch(selectExistingConversationByPhone(PHONE_A))).toBe('local-incoming')
    const matches = selectConversationsByPhoneNumber(store.getState(), PHONE_A)
    expect(matches).toHaveLength(1)
    expect(matches[0]?.id).toBe('local-incoming')
  })

  it('fills a missing username and preserves existing valid identity on repeated lookup', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'local-incoming',
        messageId: 'msg-in',
        providerMessageId: 'in-1',
        timestamp: 10_000,
        text: 'входящее',
        phoneNumber: PHONE_A,
      }),
    )

    const firstResolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Анна Тестовая',
      }),
    )
    const secondResolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Другое имя',
      }),
    )

    const conversation = selectConversationByChatId(store.getState(), CHAT_A)
    expect(firstResolution).toEqual({ kind: 'resolved', conversationId: 'local-incoming' })
    expect(secondResolution).toEqual({ kind: 'resolved', conversationId: 'local-incoming' })
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(conversation?.phoneNumber).toBe(PHONE_A)
    expect(conversation?.username).toBe('Анна Тестовая')
    expect(conversation?.messages).toHaveLength(1)
  })

  it('creates a new conversation when lookup finds no existing match', () => {
    const { store } = createTestStore()

    const resolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Анна Тестовая',
      }),
    )

    const conversation = selectConversationByChatId(store.getState(), CHAT_A)
    expect(resolution).toEqual({ kind: 'resolved', conversationId: conversation?.id })
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(conversation?.phoneNumber).toBe(PHONE_A)
    expect(conversation?.username).toBe('Анна Тестовая')
    expect(conversation?.messages).toEqual([])
    expect(conversation?.draft).toBe('')
  })

  it('records a phone identity conflict without changing the existing conversation', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-b',
        messageId: 'msg-b',
        providerMessageId: 'in-b',
        timestamp: 10_000,
        text: 'чат B',
        phoneNumber: PHONE_A,
        username: 'Контакт B',
      }),
    )
    store.dispatch(draftChanged({ conversationId: 'local-b', draft: 'черновик B' }))

    const originalB = selectConversationByChatId(store.getState(), CHAT_B)
    const firstResolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Анна Тестовая',
      }),
    )
    const secondResolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Повторный конфликт',
      }),
    )

    const conversationB = selectConversationByChatId(store.getState(), CHAT_B)
    expect(firstResolution).toEqual({ kind: 'identityConflict' })
    expect(secondResolution).toEqual({ kind: 'identityConflict' })
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(selectConversationByChatId(store.getState(), CHAT_A)).toBeUndefined()
    expect(conversationB?.id).toBe(originalB?.id)
    expect(conversationB?.chatId).toBe(CHAT_B)
    expect(conversationB?.phoneNumber).toBe(PHONE_A)
    expect(conversationB?.username).toBe('Контакт B')
    expect(conversationB?.draft).toBe('черновик B')
    expect(conversationB?.messages.map((message) => message.id)).toEqual(['msg-b'])
    const matches = selectConversationsByPhoneNumber(store.getState(), PHONE_A)
    expect(matches).toHaveLength(1)
    expect(matches[0]?.chatId).toBe(CHAT_B)
    expect(store.dispatch(selectExistingConversationByPhone(PHONE_A))).toBeNull()
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])
  })

  it('treats multiple local conversations with the same phone as an ambiguous mapping', () => {
    const { store } = createTestStore()

    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-b',
        messageId: 'msg-b',
        providerMessageId: 'in-b',
        timestamp: 10_000,
        text: 'второй чат',
        phoneNumber: PHONE_A,
      }),
    )

    expect(store.dispatch(selectExistingConversationByPhone(PHONE_A))).toBeNull()

    const resolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Анна Тестовая',
      }),
    )

    expect(resolution).toEqual({ kind: 'identityConflict' })
    expect(store.getState().chat.conversations).toHaveLength(2)
    expect(selectConversationByChatId(store.getState(), CHAT_A)?.username).toBe('Анна')
    expect(selectConversationByChatId(store.getState(), CHAT_B)?.id).toBe('local-b')
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])
  })

  it('clears a recorded conflict when a fresh lookup confirms the local mapping', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-b',
        messageId: 'msg-b',
        providerMessageId: 'in-b',
        timestamp: 10_000,
        text: 'чат B',
        phoneNumber: PHONE_A,
      }),
    )
    store.dispatch(draftChanged({ conversationId: 'local-b', draft: 'черновик B' }))

    expect(
      store.dispatch(
        selectOrCreateConversation({
          chatId: CHAT_A,
          phoneNumber: PHONE_A,
          username: 'Анна Тестовая',
        }),
      ),
    ).toEqual({ kind: 'identityConflict' })

    const resolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_B,
        phoneNumber: PHONE_A,
        username: 'Контакт B',
      }),
    )

    const conversationB = selectConversationByChatId(store.getState(), CHAT_B)
    expect(resolution).toEqual({ kind: 'resolved', conversationId: 'local-b' })
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(conversationB?.id).toBe('local-b')
    expect(conversationB?.phoneNumber).toBe(PHONE_A)
    expect(conversationB?.username).toBe('Контакт B')
    expect(conversationB?.draft).toBe('черновик B')
    expect(conversationB?.messages.map((message) => message.id)).toEqual(['msg-b'])
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([])
    expect(store.dispatch(selectExistingConversationByPhone(PHONE_A))).toBe('local-b')
  })

  it('keeps the original phone mapping when another phone resolves to the same provider chat', () => {
    const { store } = createTestStore()

    store.dispatch(
      conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна Тестовая' }),
    )
    const original = selectConversationByChatId(store.getState(), CHAT_A)
    if (!original) {
      throw new Error('Expected the original conversation')
    }

    store.dispatch(draftChanged({ conversationId: original.id, draft: 'черновик A' }))
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: original.id,
        messageId: 'msg-a',
        providerMessageId: 'in-a',
        timestamp: 10_000,
        text: 'история A',
        phoneNumber: PHONE_A,
      }),
    )

    const resolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_B,
        username: 'Контакт B',
      }),
    )

    const conversation = selectConversationByChatId(store.getState(), CHAT_A)
    expect(resolution).toEqual({ kind: 'resolved', conversationId: original.id })
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(conversation?.id).toBe(original.id)
    expect(conversation?.phoneNumber).toBe(PHONE_A)
    expect(conversation?.username).toBe('Анна Тестовая')
    expect(conversation?.draft).toBe('черновик A')
    expect(conversation?.messages.map((message) => message.id)).toEqual(['msg-a'])
    expect(store.dispatch(selectExistingConversationByPhone(PHONE_A))).toBe(original.id)
    expect(store.dispatch(selectExistingConversationByPhone(PHONE_B))).toBeNull()
    expect(selectConversationsByPhoneNumber(store.getState(), PHONE_B)).toEqual([])
  })

  it('clears conflict information when the session is reset', () => {
    const { store } = createTestStore()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_B,
        conversationId: 'local-b',
        messageId: 'msg-b',
        providerMessageId: 'in-b',
        timestamp: 10_000,
        text: 'чат B',
        phoneNumber: PHONE_A,
      }),
    )
    store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
      }),
    )
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([PHONE_A])

    store.dispatch(sessionReset())

    expect(store.getState().chat.conversations).toEqual([])
    expect(selectConflictedPhoneNumbers(store.getState())).toEqual([])
    expect(store.dispatch(selectExistingConversationByPhone(PHONE_A))).toBeNull()

    const resolution = store.dispatch(
      selectOrCreateConversation({
        chatId: CHAT_A,
        phoneNumber: PHONE_A,
        username: 'Анна Тестовая',
      }),
    )
    expect(resolution.kind).toBe('resolved')
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(selectConversationByChatId(store.getState(), CHAT_A)?.phoneNumber).toBe(PHONE_A)
  })
})
