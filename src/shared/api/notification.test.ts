import { describe, expect, it } from 'vitest'
import { incomingTextBody } from '@/test/fixtures'
import {
  normalizeIncomingNotification,
  resolveNormalizedNotification,
  type NotificationClassifyContext,
} from './notification'

const unknownChat = { isKnownChatId: () => false }

function classifyIncomingNotification(body: unknown, context: NotificationClassifyContext) {
  return resolveNormalizedNotification(normalizeIncomingNotification(body), context)
}

describe('incoming notification mapping', () => {
  it('preserves text literally and drops unrelated payload fields', () => {
    const classified = classifyIncomingNotification(
      incomingTextBody({
        idMessage: 'm1',
        text: 'Привет <b>мир</b>',
        chatType: 'user',
        senderPhoneNumber: 79990001122,
      }),
      unknownChat,
    )

    expect(classified).toEqual({
      kind: 'incomingText',
      message: {
        chatId: '10000000',
        providerMessageId: 'm1',
        timestamp: 1763115112000,
        text: 'Привет <b>мир</b>',
        username: 'Тестовый контакт',
        phoneNumber: '79990001122',
      },
    })
  })

  it('accepts a missing chatType when the chat ID is direct or already known', () => {
    const direct = classifyIncomingNotification(
      incomingTextBody({ idMessage: 'm2', text: 'direct' }),
      unknownChat,
    )
    expect(direct.kind).toBe('incomingText')

    const unknownOpaque = classifyIncomingNotification(
      incomingTextBody({ chatId: 'user@legacy', idMessage: 'm3', text: 'unknown' }),
      unknownChat,
    )
    expect(unknownOpaque.kind).toBe('malformed')

    const knownOpaque = classifyIncomingNotification(
      incomingTextBody({ chatId: 'user@legacy', idMessage: 'm4', text: 'known' }),
      { isKnownChatId: (chatId: string) => chatId === 'user@legacy' },
    )
    expect(knownOpaque.kind).toBe('incomingText')
  })

  it('creates an incoming message without a phone number', () => {
    const classified = classifyIncomingNotification(
      incomingTextBody({ idMessage: 'm5', text: 'без телефона', chatType: 'user' }),
      unknownChat,
    )

    expect(classified.kind).toBe('incomingText')
    if (classified.kind === 'incomingText') {
      expect(classified.message.phoneNumber).toBeUndefined()
    }
  })

  it.each([
    [{ typeWebhook: 'outgoingMessageStatus' }, 'status'],
    [
      {
        typeWebhook: 'incomingMessageReceived',
        timestamp: 1763115112,
        idMessage: 'img-1',
        senderData: { chatId: '10000000', chatType: 'user' },
        messageData: { typeMessage: 'imageMessage' },
      },
      'nonTextMessage',
    ],
  ])('ignores status and media events', (body, reason) => {
    expect(classifyIncomingNotification(body, unknownChat)).toEqual({ kind: 'ignored', reason })
  })

  it('treats an unknown explicit chat type as malformed', () => {
    expect(
      classifyIncomingNotification(
        incomingTextBody({ idMessage: 'm6', text: 'unknown type', chatType: 'newsletter' }),
        unknownChat,
      ),
    ).toEqual({ kind: 'malformed' })
  })

  it('treats malformed text as unprocessable', () => {
    expect(
      normalizeIncomingNotification({
        typeWebhook: 'incomingMessageReceived',
        timestamp: 1763115112,
        idMessage: 'm7',
        senderData: { chatId: '10000000', chatType: 'user' },
        messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: '   ' } },
      }),
    ).toEqual({ kind: 'malformed' })
  })

  it.each(['constructor', 'toString', '__proto__'])(
    'does not treat inherited webhook key %s as an ignored type',
    (typeWebhook) => {
      const classified = normalizeIncomingNotification({ typeWebhook })
      expect(classified).toEqual({ kind: 'malformed' })
      expect(classified).not.toHaveProperty('reason')
    },
  )

  it.each([
    ['-', undefined],
    ['-abc', undefined],
    ['-01', undefined],
    ['-0', 'user'],
    ['-10000000', 'user'],
  ])('keeps malformed or conflicting chat id %s from authorizing deletion', (chatId, chatType) => {
    expect(
      classifyIncomingNotification(
        incomingTextBody({ chatId, idMessage: 'neg-1', text: 'группа?', chatType }),
        { isKnownChatId: () => true },
      ),
    ).toEqual({ kind: 'malformed' })
  })

  it.each([
    [{ chatId: '10000000', chatType: 'user' }, 'incomingText'],
    [{ chatId: '10000000' }, 'incomingText'],
    [{ chatId: '-10000000000000', chatType: 'supergroup' }, 'ignored'],
    [{ chatId: '-10000000', chatType: 'group' }, 'ignored'],
    [{ chatId: '-10000000000000' }, 'ignored'],
    [{ chatId: '10000000', chatType: 'bot' }, 'ignored'],
    [{ chatId: '-10000000000000', chatType: 'channel' }, 'ignored'],
  ] as const)('classifies legitimate chat %# as $expectedKind', (fields, expectedKind) => {
    const classified = classifyIncomingNotification(
      incomingTextBody({
        chatId: fields.chatId,
        idMessage: 'scope-1',
        text: 'проверка',
        chatType: 'chatType' in fields ? fields.chatType : undefined,
      }),
      unknownChat,
    )

    expect(classified.kind).toBe(expectedKind)
    if (classified.kind === 'ignored') {
      expect(classified.reason).toBe('outOfScopeChat')
    }
  })

  it('does not let an unknown explicit chat type use the known-chat fallback', () => {
    expect(
      classifyIncomingNotification(
        incomingTextBody({
          chatId: 'user@legacy',
          idMessage: 'm8',
          text: 'unknown type',
          chatType: 'newsletter',
        }),
        { isKnownChatId: () => true },
      ),
    ).toEqual({ kind: 'malformed' })
  })

  it('keeps raw payload fields out of normalized results', () => {
    const classified = normalizeIncomingNotification({
      typeWebhook: 'incomingMessageReceived',
      timestamp: 1763115112,
      idMessage: 'm9',
      senderData: { chatId: '10000000', chatType: 'user', senderPhoneNumber: 79990001122 },
      messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'ok' } },
      instanceData: { marker: 'RAW_NOTIFICATION_BODY_MARKER' },
    })

    expect(JSON.stringify(classified)).not.toContain('RAW_NOTIFICATION_BODY_MARKER')
    expect(classified).not.toHaveProperty('instanceData')
    expect(classified).not.toHaveProperty('senderData')
  })
})
