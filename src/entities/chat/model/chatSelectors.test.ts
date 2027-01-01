import { describe, expect, it } from 'vitest'
import { createTestStore } from '@/test/store'
import { CHAT_A, PHONE_A } from '@/test/fixtures'
import {
  selectConversationByChatId,
  selectConversationMessages,
  selectConversationPreviewById,
} from './chatSelectors'
import {
  conversationAdded,
  draftChanged,
  incomingTextReceived,
  outgoingMessageAccepted,
  outgoingMessageQueued,
} from './chatSlice'

function createConversation() {
  const { store } = createTestStore()
  store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
  const conversation = store.getState().chat.conversations[0]
  if (!conversation) {
    throw new Error('Expected a conversation')
  }

  return { store, conversationId: conversation.id }
}

describe('conversation message ordering', () => {
  it('keeps a same-second outgoing message before a later incoming reply', () => {
    const { store, conversationId } = createConversation()

    store.dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: 'out-1',
          timestamp: 10_400,
          direction: 'outgoing',
          text: 'исходящее',
          status: 'pending',
        },
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-1',
        providerMessageId: 'reply-1',
        timestamp: 10_000,
        text: 'входящий ответ',
      }),
    )

    const ordered = selectConversationMessages(store.getState(), conversationId)
    const preview = selectConversationPreviewById(store.getState(), conversationId)

    expect(ordered.map((message) => message.id)).toEqual(['out-1', 'in-1'])
    expect(ordered.map((message) => message.text)).toEqual(['исходящее', 'входящий ответ'])
    expect(preview?.text).toBe('входящий ответ')
    expect(preview?.timestamp).toBe(10_000)
  })

  it('keeps insertion order for same-second messages in mixed directions', () => {
    const { store, conversationId } = createConversation()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-1',
        providerMessageId: 'reply-1',
        timestamp: 10_000,
        text: 'первый входящий',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-2',
        providerMessageId: 'reply-2',
        timestamp: 10_000,
        text: 'второй входящий',
      }),
    )
    store.dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: 'out-1',
          timestamp: 10_400,
          direction: 'outgoing',
          text: 'исходящий ответ',
          status: 'pending',
        },
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-3',
        providerMessageId: 'reply-3',
        timestamp: 10_000,
        text: 'третий входящий',
      }),
    )

    expect(
      selectConversationMessages(store.getState(), conversationId).map((message) => message.id),
    ).toEqual(['in-1', 'in-2', 'out-1', 'in-3'])

    store.dispatch(
      outgoingMessageAccepted({
        conversationId,
        messageId: 'out-1',
        providerMessageId: 'OUT-1',
      }),
    )

    const afterStatus = selectConversationMessages(store.getState(), conversationId)
    expect(afterStatus.map((message) => message.id)).toEqual(['in-1', 'in-2', 'out-1', 'in-3'])
    expect(afterStatus[2]?.status).toBe('accepted')
    expect(selectConversationPreviewById(store.getState(), conversationId)?.text).toBe(
      'третий входящий',
    )
  })

  it('places a later older notification before newer messages without changing stored order', () => {
    const { store, conversationId } = createConversation()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-new',
        providerMessageId: 'newer',
        timestamp: 11_000,
        text: 'новое',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-boundary',
        providerMessageId: 'boundary',
        timestamp: 10_999,
        text: 'граница секунды',
      }),
    )
    store.dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: 'out-later',
          timestamp: 12_400,
          direction: 'outgoing',
          text: 'позже',
          status: 'accepted',
        },
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-old',
        providerMessageId: 'older',
        timestamp: 10_000,
        text: 'старое уведомление',
      }),
    )

    const stored = selectConversationByChatId(store.getState(), CHAT_A)
    const ordered = selectConversationMessages(store.getState(), conversationId)
    const preview = selectConversationPreviewById(store.getState(), conversationId)

    expect(stored?.messages.map((message) => message.id)).toEqual([
      'in-new',
      'in-boundary',
      'out-later',
      'in-old',
    ])
    expect(stored?.messages.map((message) => message.timestamp)).toEqual([
      11_000, 10_999, 12_400, 10_000,
    ])
    // 10_999 and 10_000 share a second, so insertion order keeps the boundary first.
    expect(ordered.map((message) => message.id)).toEqual([
      'in-boundary',
      'in-old',
      'in-new',
      'out-later',
    ])
    expect(ordered.map((message) => Math.floor(message.timestamp / 1000))).toEqual([10, 10, 11, 12])
    expect(preview?.text).toBe('позже')
    expect(preview?.timestamp).toBe(12_400)
  })

  it('keeps cross-second chronological order and the selected preview timestamp', () => {
    const { store, conversationId } = createConversation()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-later',
        providerMessageId: 'later',
        timestamp: 12_000,
        text: 'позже',
      }),
    )
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-earlier',
        providerMessageId: 'earlier',
        timestamp: 11_000,
        text: 'раньше',
      }),
    )

    expect(
      selectConversationMessages(store.getState(), conversationId).map((message) => message.id),
    ).toEqual(['in-earlier', 'in-later'])
    expect(selectConversationPreviewById(store.getState(), conversationId)).toEqual({
      text: 'позже',
      timestamp: 12_000,
    })
  })

  it('normalizes preview whitespace and returns undefined for empty or missing conversations', () => {
    const { store, conversationId } = createConversation()

    expect(selectConversationPreviewById(store.getState(), conversationId)).toBeUndefined()
    expect(selectConversationPreviewById(store.getState(), 'missing')).toBeUndefined()

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'in-1',
        providerMessageId: 'reply-1',
        timestamp: 10_000,
        text: '  привет   мир  ',
      }),
    )

    expect(selectConversationPreviewById(store.getState(), conversationId)).toEqual({
      text: 'привет мир',
      timestamp: 10_000,
    })

    const previewBeforeDraft = selectConversationPreviewById(store.getState(), conversationId)
    store.dispatch(draftChanged({ conversationId, draft: 'черновик' }))
    expect(selectConversationPreviewById(store.getState(), conversationId)).toBe(previewBeforeDraft)
  })
})
