import { describe, expect, it } from 'vitest'
import {
  conversationAdded,
  draftChanged,
  incomingTextReceived,
  outgoingMessageFailed,
  outgoingMessageQueued,
} from '@/entities/chat/model/chatSlice'
import type { ChatMessage, Conversation } from '@/entities/chat/model/types'
import { UNCERTAIN_SEND_MESSAGE, UNCERTAIN_SEND_WARNING } from '@/entities/chat/model/messageStatus'
import { createTestStore } from '@/test/store'
import { CHAT_A, PHONE_A } from '@/test/fixtures'
import {
  collectChatAnnouncements,
  createChatAnnouncementSnapshot,
  formatPoliteAnnouncements,
} from './chatAnnouncements'

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'local-1',
    chatId: '10000000',
    username: 'Анна',
    messages: [],
    draft: '',
    ...overrides,
  }
}

function incoming(id: string, text: string, providerMessageId = id): ChatMessage {
  return {
    id,
    providerMessageId,
    timestamp: 10,
    direction: 'incoming',
    text,
  }
}

function trackMessageReads(messages: ChatMessage[]) {
  let reads = 0
  const tracked = new Proxy(messages, {
    get(target, property, receiver) {
      if (
        property === Symbol.iterator ||
        (typeof property === 'string' && /^\d+$/.test(property))
      ) {
        reads += 1
      }
      return Reflect.get(target, property, receiver)
    },
  })

  return {
    messages: tracked,
    reads: () => reads,
  }
}

describe('chatAnnouncements', () => {
  it('stays silent for the initial snapshot and conversation-only updates', () => {
    const snapshot = createChatAnnouncementSnapshot()
    const initial = conversation({
      messages: [incoming('in-1', 'история')],
    })

    expect(collectChatAnnouncements([initial], 'local-1', snapshot, false)).toEqual({
      polite: [],
      urgent: [],
    })

    const renamed = conversation({
      username: 'Мария',
      draft: 'черновик',
      messages: initial.messages,
    })
    expect(collectChatAnnouncements([renamed], undefined, snapshot, true)).toEqual({
      polite: [],
      urgent: [],
    })
  })

  it('announces identical incoming messages by stable id and ignores duplicate receipts', () => {
    const snapshot = createChatAnnouncementSnapshot()
    collectChatAnnouncements([conversation()], 'local-1', snapshot, false)

    const first = conversation({
      messages: [incoming('in-1', 'повтор', 'provider-1')],
    })
    expect(collectChatAnnouncements([first], 'local-1', snapshot, true).polite).toEqual([
      {
        conversationId: 'local-1',
        title: 'Анна',
        isActive: true,
        text: 'повтор',
      },
    ])

    const duplicateReceipt = conversation({
      messages: first.messages,
    })
    expect(collectChatAnnouncements([duplicateReceipt], 'local-1', snapshot, true).polite).toEqual(
      [],
    )

    const identicalFollowUp = conversation({
      messages: [...first.messages, incoming('in-2', 'повтор', 'provider-2')],
    })
    expect(collectChatAnnouncements([identicalFollowUp], 'local-1', snapshot, true).polite).toEqual(
      [
        {
          conversationId: 'local-1',
          title: 'Анна',
          isActive: true,
          text: 'повтор',
        },
      ],
    )
  })

  it('announces background messages without the body and failed sends with status text', () => {
    const snapshot = createChatAnnouncementSnapshot()
    const first = conversation({ id: 'local-1', username: 'Анна' })
    const second = conversation({
      id: 'local-2',
      chatId: '20000000',
      username: 'Борис',
    })
    collectChatAnnouncements([first, second], 'local-1', snapshot, false)

    const withBackground = [
      first,
      conversation({
        ...second,
        messages: [incoming('in-b', 'секретный текст')],
      }),
    ]
    expect(collectChatAnnouncements(withBackground, 'local-1', snapshot, true).polite).toEqual([
      {
        conversationId: 'local-2',
        title: 'Борис',
        isActive: false,
        text: 'секретный текст',
      },
    ])
    expect(
      formatPoliteAnnouncements(
        collectChatAnnouncements(withBackground, 'local-1', snapshot, true).polite,
      ),
    ).toBe('')

    const failed = [
      conversation({
        ...first,
        messages: [
          {
            id: 'out-1',
            timestamp: 13,
            direction: 'outgoing',
            text: 'исходящее',
            status: 'failed',
            error: 'network',
          },
        ],
      }),
      withBackground[1]!,
    ]
    expect(collectChatAnnouncements(failed, 'local-2', snapshot, true).urgent).toEqual([
      {
        conversationId: 'local-1',
        title: 'Анна',
        isActive: false,
        statusText: 'Не удалось выполнить сетевой запрос.',
      },
    ])
  })

  it('groups a burst by conversation without exposing background bodies', () => {
    expect(
      formatPoliteAnnouncements([
        {
          conversationId: 'local-1',
          title: 'Контакт №1',
          isActive: true,
          text: 'один',
        },
        {
          conversationId: 'local-1',
          title: 'Контакт №1',
          isActive: true,
          text: 'два',
        },
        {
          conversationId: 'local-1',
          title: 'Контакт №1',
          isActive: true,
          text: 'три',
        },
        {
          conversationId: 'local-1',
          title: 'Контакт №1',
          isActive: true,
          text: 'четыре',
        },
        {
          conversationId: 'local-1',
          title: 'Контакт №1',
          isActive: true,
          text: 'пять',
        },
        {
          conversationId: 'local-2',
          title: 'Борис',
          isActive: false,
          text: 'секрет',
        },
      ]),
    ).toBe('Контакт №1 — 5 новых сообщений Новое сообщение от Борис')
  })

  it('detects a pending-to-uncertain update without relying on history length', () => {
    const snapshot = createChatAnnouncementSnapshot()
    const pending = conversation({
      messages: [
        {
          id: 'out-1',
          timestamp: 13,
          direction: 'outgoing',
          text: 'исходящее',
          status: 'pending',
        },
      ],
    })
    collectChatAnnouncements([pending], 'local-1', snapshot, false)

    const uncertain = conversation({
      messages: [
        {
          id: 'out-1',
          timestamp: 13,
          direction: 'outgoing',
          text: 'исходящее',
          status: 'uncertain',
          error: 'timeout',
        },
      ],
    })
    expect(uncertain.messages).toHaveLength(pending.messages.length)
    expect(collectChatAnnouncements([uncertain], 'local-1', snapshot, true).urgent).toEqual([
      {
        conversationId: 'local-1',
        title: 'Анна',
        isActive: true,
        statusText: `${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`,
      },
    ])
  })

  it('announces the first live message of a newly created conversation', () => {
    const snapshot = createChatAnnouncementSnapshot()
    collectChatAnnouncements([], undefined, snapshot, false)

    const created = conversation({
      id: 'anon-1',
      username: undefined,
      messages: [incoming('in-new', 'первое')],
    })
    expect(collectChatAnnouncements([created], undefined, snapshot, true).polite).toEqual([
      {
        conversationId: 'anon-1',
        title: 'Контакт №1',
        isActive: false,
        text: 'первое',
      },
    ])
  })

  it('skips unchanged message arrays on drafts and unrelated conversation updates', () => {
    const snapshot = createChatAnnouncementSnapshot()
    const firstMessages = trackMessageReads([incoming('in-1', 'история')])
    const secondMessages = trackMessageReads([])
    const first = conversation({ id: 'local-1', messages: firstMessages.messages })
    const second = conversation({
      id: 'local-2',
      chatId: '20000000',
      username: 'Борис',
      messages: secondMessages.messages,
    })

    collectChatAnnouncements([first, second], 'local-1', snapshot, false)
    expect(firstMessages.reads()).toBeGreaterThan(0)
    const firstReadsAfterSeed = firstMessages.reads()
    const secondReadsAfterSeed = secondMessages.reads()

    const drafted = conversation({
      ...first,
      draft: 'черновик',
      messages: firstMessages.messages,
    })
    expect(collectChatAnnouncements([drafted, second], 'local-1', snapshot, true)).toEqual({
      polite: [],
      urgent: [],
    })
    expect(firstMessages.reads()).toBe(firstReadsAfterSeed)
    expect(secondMessages.reads()).toBe(secondReadsAfterSeed)

    const updatedSecondMessages = trackMessageReads([incoming('in-2', 'новое')])
    const updatedSecond = conversation({
      ...second,
      messages: updatedSecondMessages.messages,
    })
    expect(
      collectChatAnnouncements([drafted, updatedSecond], 'local-1', snapshot, true).polite,
    ).toEqual([
      {
        conversationId: 'local-2',
        title: 'Борис',
        isActive: false,
        text: 'новое',
      },
    ])
    expect(firstMessages.reads()).toBe(firstReadsAfterSeed)
    expect(updatedSecondMessages.reads()).toBeGreaterThan(0)
  })

  it('does not rescan histories when the conversations collection is unchanged', () => {
    const snapshot = createChatAnnouncementSnapshot()
    const tracked = trackMessageReads([incoming('in-1', 'история')])
    const conversations = [conversation({ messages: tracked.messages })]
    collectChatAnnouncements(conversations, 'local-1', snapshot, false)
    const readsAfterSeed = tracked.reads()

    expect(collectChatAnnouncements(conversations, 'local-1', snapshot, true)).toEqual({
      polite: [],
      urgent: [],
    })
    expect(tracked.reads()).toBe(readsAfterSeed)
  })

  it('keeps duplicate receipts silent when identity enrichment replaces the conversation', () => {
    const { store } = createTestStore()
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'local-a',
        messageId: 'msg-1',
        providerMessageId: 'provider-1',
        timestamp: 10,
        text: 'уже есть',
      }),
    )

    const snapshot = createChatAnnouncementSnapshot()
    collectChatAnnouncements(store.getState().chat.conversations, 'local-a', snapshot, false)
    const previousMessages = store.getState().chat.conversations[0]?.messages

    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId: 'ignored',
        messageId: 'msg-2',
        providerMessageId: 'provider-1',
        timestamp: 11,
        text: 'уже есть',
        username: 'Анна',
        phoneNumber: PHONE_A,
      }),
    )

    const conversations = store.getState().chat.conversations
    expect(conversations[0]?.username).toBe('Анна')
    expect(conversations[0]?.messages).toBe(previousMessages)
    expect(collectChatAnnouncements(conversations, 'local-a', snapshot, true)).toEqual({
      polite: [],
      urgent: [],
    })
  })

  it('keeps draft edits on the unchanged-history fast path in the store', () => {
    const { store } = createTestStore()
    store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A, username: 'Анна' }))
    const conversationId = store.getState().chat.conversations[0]!.id
    store.dispatch(
      incomingTextReceived({
        chatId: CHAT_A,
        conversationId,
        messageId: 'msg-1',
        providerMessageId: 'provider-1',
        timestamp: 10,
        text: 'история',
        username: 'Анна',
      }),
    )
    store.dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: 'out-1',
          timestamp: 11,
          direction: 'outgoing',
          text: 'черновик отправки',
          status: 'pending',
        },
      }),
    )

    const snapshot = createChatAnnouncementSnapshot()
    collectChatAnnouncements(store.getState().chat.conversations, conversationId, snapshot, false)
    const beforeDraft = store.getState().chat.conversations
    store.dispatch(draftChanged({ conversationId, draft: 'печатаю' }))
    const afterDraft = store.getState().chat.conversations

    expect(afterDraft).not.toBe(beforeDraft)
    expect(afterDraft[0]?.messages).toBe(beforeDraft[0]?.messages)
    expect(collectChatAnnouncements(afterDraft, conversationId, snapshot, true)).toEqual({
      polite: [],
      urgent: [],
    })

    store.dispatch(
      outgoingMessageFailed({
        conversationId,
        messageId: 'out-1',
        status: 'uncertain',
        error: 'timeout',
      }),
    )
    const afterFailure = store.getState().chat.conversations
    expect(afterFailure[0]?.messages).toHaveLength(afterDraft[0]?.messages.length ?? 0)
    expect(collectChatAnnouncements(afterFailure, conversationId, snapshot, true).urgent).toEqual([
      {
        conversationId,
        title: 'Анна',
        isActive: true,
        statusText: `${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`,
      },
    ])
  })
})
