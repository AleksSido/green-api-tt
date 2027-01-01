import { isBlankMessage } from '@/shared/lib/messageText'

export type IncomingTextNotification = {
  chatId: string
  providerMessageId: string
  timestamp: number
  text: string
  username?: string
  phoneNumber?: string
}

export type IgnoredNotificationReason =
  'nonTextMessage' | 'outOfScopeChat' | 'outgoingEcho' | 'status' | 'instanceEvent'

export type DirectChatIdentification = 'explicitUser' | 'directChatId' | 'knownChatRequired'

export type NormalizedNotification =
  | {
      kind: 'incomingText'
      message: IncomingTextNotification
      chatIdentification: DirectChatIdentification
    }
  | { kind: 'ignored'; reason: IgnoredNotificationReason }
  | { kind: 'malformed' }

export type ClassifiedNotification =
  | { kind: 'incomingText'; message: IncomingTextNotification }
  | { kind: 'ignored'; reason: IgnoredNotificationReason }
  | { kind: 'malformed' }

export type NotificationClassifyContext = {
  isKnownChatId: (chatId: string) => boolean
}

const IGNORED_WEBHOOK_REASONS = new Map<string, IgnoredNotificationReason>([
  ['outgoingMessageReceived', 'outgoingEcho'],
  ['outgoingAPIMessageReceived', 'outgoingEcho'],
  ['outgoingMessageStatus', 'status'],
  ['stateInstanceChanged', 'instanceEvent'],
  ['quotaExceeded', 'instanceEvent'],
])

const DOCUMENTED_NON_TEXT_TYPES = new Set([
  'imageMessage',
  'videoMessage',
  'documentMessage',
  'audioMessage',
  'locationMessage',
  'contactMessage',
  'pollMessage',
  'pollUpdateMessage',
  'stickerMessage',
  'reactionMessage',
  'editedMessage',
  'deletedMessage',
])

const OUT_OF_SCOPE_CHAT_TYPES = new Set(['group', 'supergroup', 'channel', 'bot'])

type ChatTypeKind = 'user' | 'outOfScope' | 'missing' | 'unknown' | 'invalid'

export function normalizeIncomingNotification(body: unknown): NormalizedNotification {
  if (!isRecord(body) || typeof body.typeWebhook !== 'string' || body.typeWebhook === '') {
    return { kind: 'malformed' }
  }

  const ignoredReason = IGNORED_WEBHOOK_REASONS.get(body.typeWebhook)
  if (ignoredReason) {
    return { kind: 'ignored', reason: ignoredReason }
  }

  if (body.typeWebhook !== 'incomingMessageReceived') {
    // Unknown webhook types may still carry a later reply. Keep them in the queue.
    return { kind: 'malformed' }
  }

  if (!isRecord(body.messageData) || typeof body.messageData.typeMessage !== 'string') {
    return { kind: 'malformed' }
  }

  const typeMessage = body.messageData.typeMessage
  if (typeMessage === '') {
    return { kind: 'malformed' }
  }

  if (DOCUMENTED_NON_TEXT_TYPES.has(typeMessage)) {
    return { kind: 'ignored', reason: 'nonTextMessage' }
  }

  const text = readIncomingText(body.messageData, typeMessage)
  if (text === null) {
    return { kind: 'malformed' }
  }

  if (!isRecord(body.senderData) || !isValidProviderId(body.senderData.chatId)) {
    return { kind: 'malformed' }
  }

  const chatId = body.senderData.chatId
  if (!isValidProviderId(body.idMessage) || !isUnixSeconds(body.timestamp)) {
    return { kind: 'malformed' }
  }

  const chatTypeKind = readChatTypeKind(body.senderData.chatType)
  if (chatTypeKind === 'unknown' || chatTypeKind === 'invalid') {
    return { kind: 'malformed' }
  }

  const chatScope = classifyChatScope(chatTypeKind, chatId)
  if (chatScope === 'malformed') {
    return { kind: 'malformed' }
  }

  if (chatScope === 'outOfScope') {
    return { kind: 'ignored', reason: 'outOfScopeChat' }
  }

  const chatIdentification = readDirectChatIdentification(chatTypeKind, chatId)
  if (!chatIdentification) {
    return { kind: 'malformed' }
  }

  const message: IncomingTextNotification = {
    chatId,
    providerMessageId: body.idMessage,
    timestamp: body.timestamp * 1000,
    text,
  }

  const username = readSenderName(body.senderData)
  if (username) {
    message.username = username
  }

  const phoneNumber = readSenderPhoneNumber(body.senderData.senderPhoneNumber)
  if (phoneNumber) {
    message.phoneNumber = phoneNumber
  }

  return { kind: 'incomingText', message, chatIdentification }
}

export function resolveNormalizedNotification(
  notification: NormalizedNotification,
  context: NotificationClassifyContext,
): ClassifiedNotification {
  if (notification.kind !== 'incomingText') {
    return notification
  }

  if (
    notification.chatIdentification === 'knownChatRequired' &&
    !context.isKnownChatId(notification.message.chatId)
  ) {
    return { kind: 'malformed' }
  }

  return { kind: 'incomingText', message: notification.message }
}

export function classifyIncomingNotification(
  body: unknown,
  context: NotificationClassifyContext,
): ClassifiedNotification {
  return resolveNormalizedNotification(normalizeIncomingNotification(body), context)
}

export function isNormalizedNotification(value: unknown): value is NormalizedNotification {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    return false
  }

  if (value.kind === 'malformed') {
    return true
  }

  if (value.kind === 'ignored') {
    return isIgnoredNotificationReason(value.reason)
  }

  return (
    value.kind === 'incomingText' &&
    isIncomingTextNotification(value.message) &&
    isDirectChatIdentification(value.chatIdentification)
  )
}

function classifyChatScope(
  chatTypeKind: ChatTypeKind,
  chatId: string,
): 'direct' | 'outOfScope' | 'malformed' {
  // Explicit group, supergroup, channel and bot types stay out of scope.
  if (chatTypeKind === 'outOfScope') {
    return 'outOfScope'
  }

  if (isRecognizedNegativeNumericChatId(chatId)) {
    // A negative Telegram id is group evidence unless the payload also claims a direct chat.
    return chatTypeKind === 'user' ? 'malformed' : 'outOfScope'
  }

  // A lone hyphen or other malformed negative id must not authorize deletion.
  if (chatId.startsWith('-')) {
    return 'malformed'
  }

  return 'direct'
}

function readDirectChatIdentification(
  chatTypeKind: ChatTypeKind,
  chatId: string,
): DirectChatIdentification | null {
  if (chatTypeKind === 'user') {
    return 'explicitUser'
  }

  if (chatTypeKind !== 'missing') {
    return null
  }

  // Receive examples may omit chatType. A positive numeric Telegram id is direct-chat evidence.
  if (isPositiveNumericChatId(chatId)) {
    return 'directChatId'
  }

  // Known conversations can still be matched later when the provider omits chatType.
  return 'knownChatRequired'
}

function readChatTypeKind(value: unknown): ChatTypeKind {
  if (value === undefined || value === null || value === '') {
    return 'missing'
  }

  if (typeof value !== 'string') {
    return 'invalid'
  }

  if (value === 'user') {
    return 'user'
  }

  if (OUT_OF_SCOPE_CHAT_TYPES.has(value)) {
    return 'outOfScope'
  }

  return 'unknown'
}

function readIncomingText(
  messageData: Record<string, unknown>,
  typeMessage: string,
): string | null {
  if (typeMessage === 'textMessage') {
    return readNonBlankText(readNestedText(messageData.textMessageData, 'textMessage'))
  }

  // URL texts and some quoted replies use these documented text payloads.
  if (typeMessage === 'extendedTextMessage' || typeMessage === 'quotedMessage') {
    return (
      readNonBlankText(readNestedText(messageData.textMessageData, 'textMessage')) ??
      readNonBlankText(readNestedText(messageData.extendedTextMessageData, 'text'))
    )
  }

  return null
}

function isPositiveNumericChatId(chatId: string): boolean {
  return /^[1-9]\d*$/.test(chatId)
}

function isRecognizedNegativeNumericChatId(chatId: string): boolean {
  return /^-[1-9]\d*$/.test(chatId)
}

function readSenderName(senderData: Record<string, unknown>): string | undefined {
  return (
    readUsefulName(senderData.senderContactName) ??
    readUsefulName(senderData.senderName) ??
    readUsefulName(senderData.chatName)
  )
}

function readUsefulName(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

function readSenderPhoneNumber(value: unknown): string | undefined {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) {
      return undefined
    }

    const digits = String(value)
    return isCanonicalPhoneNumber(digits) ? digits : undefined
  }

  if (typeof value === 'string' && isCanonicalPhoneNumber(value)) {
    return value
  }

  return undefined
}

function readNestedText(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined
}

function readNonBlankText(value: unknown): string | null {
  if (typeof value !== 'string' || isBlankMessage(value)) {
    return null
  }

  return value
}

function isValidProviderId(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim()
}

function isUnixSeconds(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value > 0 && value < 1_000_000_000_000
  )
}

function isCanonicalPhoneNumber(phoneNumber: string): boolean {
  return /^[1-9]\d{0,14}$/.test(phoneNumber)
}

function isIncomingTextNotification(value: unknown): value is IncomingTextNotification {
  if (!isRecord(value)) {
    return false
  }

  if (
    !isValidProviderId(value.chatId) ||
    !isValidProviderId(value.providerMessageId) ||
    typeof value.timestamp !== 'number' ||
    !Number.isFinite(value.timestamp) ||
    typeof value.text !== 'string' ||
    isBlankMessage(value.text)
  ) {
    return false
  }

  if (value.username !== undefined && typeof value.username !== 'string') {
    return false
  }

  if (value.phoneNumber !== undefined && typeof value.phoneNumber !== 'string') {
    return false
  }

  return true
}

function isDirectChatIdentification(value: unknown): value is DirectChatIdentification {
  return value === 'explicitUser' || value === 'directChatId' || value === 'knownChatRequired'
}

function isIgnoredNotificationReason(value: unknown): value is IgnoredNotificationReason {
  return (
    value === 'nonTextMessage' ||
    value === 'outOfScopeChat' ||
    value === 'outgoingEcho' ||
    value === 'status' ||
    value === 'instanceEvent'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
