import type { Conversation } from './types'

const AVATAR_COLORS = ['#075985', '#0f5f78', '#155e75', '#1d4e89', '#0e7490'] as const

export function formatInternationalPhone(phoneNumber: string): string {
  return `+${phoneNumber}`
}

export function getConversationTitle(conversation: Conversation, creationNumber: number): string {
  const username = readUsableUsername(conversation.username)
  if (username) {
    return username
  }

  if (conversation.phoneNumber) {
    return formatInternationalPhone(conversation.phoneNumber)
  }

  return `Контакт №${creationNumber}`
}

export function getConversationAvatarLabel(
  conversation: Conversation,
  creationNumber: number,
): string {
  const initials = getUsernameInitials(conversation.username)
  if (initials) {
    return initials
  }

  if (conversation.phoneNumber) {
    return conversation.phoneNumber.slice(-2)
  }

  return `К${creationNumber}`
}

export function getConversationAvatarColor(conversationId: string): string {
  let hash = 0

  for (const character of conversationId) {
    hash = (hash + character.charCodeAt(0)) % AVATAR_COLORS.length
  }

  return AVATAR_COLORS[hash] ?? AVATAR_COLORS[0]
}

function readUsableUsername(username: string | undefined): string | undefined {
  if (!username) {
    return undefined
  }

  const trimmed = username.trim()
  return trimmed === '' ? undefined : trimmed
}

function getUsernameInitials(username: string | undefined): string | undefined {
  const usable = readUsableUsername(username)
  if (!usable) {
    return undefined
  }

  // Strip a leading @ only for initials so titles can keep the original handle.
  const normalized = usable.replace(/\s+/g, ' ').replace(/^@/, '').replace(/\s+/g, ' ').trim()
  if (!normalized) {
    return undefined
  }

  const words = normalized.split(' ')
  if (words.length > 1) {
    const first = firstCodePoint(words[0] ?? '')
    const last = firstCodePoint(words[words.length - 1] ?? '')
    if (!first || !last) {
      return undefined
    }

    return `${first}${last}`.toUpperCase()
  }

  return takeCodePoints(normalized, 2).toUpperCase()
}

function firstCodePoint(value: string): string | undefined {
  return Array.from(value)[0]
}

function takeCodePoints(value: string, count: number): string {
  return Array.from(value).slice(0, count).join('')
}
