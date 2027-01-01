import { describe, expect, it } from 'vitest'
import { incomingTextBody } from '@/test/fixtures'
import { classifyIncomingNotification, normalizeIncomingNotification } from './notification'

const unknownChat = { isKnownChatId: () => false }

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
})
