import type { Conversation } from './types'

const AVATAR_COLORS = ['#075985', '#0f5f78', '#155e75', '#1d4e89', '#0e7490'] as const

export function formatInternationalPhone(phoneNumber: string): string {
  return `+${phoneNumber}`
}

export function getConversationTitle(conversation: Conversation): string {
  if (conversation.username) {
    return conversation.username
  }

  if (conversation.phoneNumber) {
    return formatInternationalPhone(conversation.phoneNumber)
  }

  return 'Контакт'
}

export function getConversationAvatarLabel(conversation: Conversation): string {
  if (conversation.username) {
    const normalized = conversation.username.replace(/^@/, '').trim()
    if (normalized.length >= 2) {
      return normalized.slice(0, 2).toUpperCase()
    }

    if (normalized.length === 1) {
      return normalized.toUpperCase()
    }
  }

  if (conversation.phoneNumber) {
    return conversation.phoneNumber.slice(-2)
  }

  return 'К'
}

export function getConversationAvatarColor(conversationId: string): string {
  let hash = 0

  for (const character of conversationId) {
    hash = (hash + character.charCodeAt(0)) % AVATAR_COLORS.length
  }

  return AVATAR_COLORS[hash] ?? AVATAR_COLORS[0]
}
