export const FAKE_CREDENTIALS = {
  idInstance: '000123',
  apiTokenInstance: 'FAKE_TOKEN_SECRET_MARKER_abc/+',
}

export const OTHER_CREDENTIALS = {
  idInstance: '000456',
  apiTokenInstance: 'OTHER_FAKE_TOKEN_MARKER_xyz',
}

export const CREDENTIAL_MARKERS = [
  FAKE_CREDENTIALS.idInstance,
  FAKE_CREDENTIALS.apiTokenInstance,
  OTHER_CREDENTIALS.idInstance,
  OTHER_CREDENTIALS.apiTokenInstance,
  'RAW_ERROR_DETAIL_MARKER',
  'https://api.green-api.com',
]

export const CHAT_A = '10000000'
export const CHAT_B = '20000000'
export const PHONE_A = '79990001122'
export const PHONE_B = '79990003344'
export const TIMESTAMP_SECONDS = 1763115112

export const SHORT_POLLING_TIMINGS = {
  minIdleGapMs: 20,
  initialBackoffMs: 20,
  maxBackoffMs: 40,
  reconcileDelayMs: 20,
  maxConsecutiveFailures: 3,
}

type TextNotificationInput = {
  receiptId: number
  chatId?: string
  idMessage: string
  text: string
  timestamp?: number
  chatType?: string | null
  senderPhoneNumber?: string | number
  senderName?: string
  extraBody?: Record<string, unknown>
}

export function textNotification(input: TextNotificationInput) {
  const chatId = input.chatId ?? CHAT_A
  const senderData: Record<string, unknown> = {
    chatId,
    sender: chatId,
    chatName: input.senderName ?? 'Тестовый контакт',
    senderName: input.senderName ?? 'Тестовый контакт',
  }

  if (input.chatType !== undefined && input.chatType !== null) {
    senderData.chatType = input.chatType
  }

  if (input.senderPhoneNumber !== undefined) {
    senderData.senderPhoneNumber = input.senderPhoneNumber
  }

  return {
    receiptId: input.receiptId,
    body: {
      typeWebhook: 'incomingMessageReceived',
      timestamp: input.timestamp ?? TIMESTAMP_SECONDS,
      idMessage: input.idMessage,
      senderData,
      messageData: {
        typeMessage: 'textMessage',
        textMessageData: { textMessage: input.text },
      },
      instanceData: { marker: 'RAW_NOTIFICATION_BODY_MARKER' },
      ...input.extraBody,
    },
  }
}

export function incomingTextBody(
  input: Omit<TextNotificationInput, 'receiptId'> & { receiptId?: number },
) {
  return textNotification({ receiptId: input.receiptId ?? 1, ...input }).body
}
