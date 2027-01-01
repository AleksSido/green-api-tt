import { createSelector } from '@reduxjs/toolkit'
import type { ChatMessage, ChatState, Conversation, ConversationPreview } from './types'

type ChatRootState = {
  chat: ChatState
}

export function selectConversations(state: ChatRootState): Conversation[] {
  return state.chat.conversations
}

export function selectConversationById(
  state: ChatRootState,
  conversationId: string | undefined,
): Conversation | undefined {
  if (!conversationId) {
    return undefined
  }

  return state.chat.conversations.find((conversation) => conversation.id === conversationId)
}

export function selectConversationByChatId(
  state: ChatRootState,
  chatId: string,
): Conversation | undefined {
  return state.chat.conversations.find((conversation) => conversation.chatId === chatId)
}

export function selectConversationByPhoneNumber(
  state: ChatRootState,
  phoneNumber: string,
): Conversation | undefined {
  return selectConversationsByPhoneNumber(state, phoneNumber)[0]
}

export function selectConversationsByPhoneNumber(
  state: ChatRootState,
  phoneNumber: string,
): Conversation[] {
  return state.chat.conversations.filter((conversation) => conversation.phoneNumber === phoneNumber)
}

export function selectConflictedPhoneNumbers(state: ChatRootState): string[] {
  return state.chat.conflictedPhoneNumbers
}

export function selectIsPhoneNumberConflicted(state: ChatRootState, phoneNumber: string): boolean {
  return state.chat.conflictedPhoneNumbers.includes(phoneNumber)
}

export const selectConversationMessages = createSelector(
  [
    (state: ChatRootState, conversationId: string | undefined) =>
      selectConversationById(state, conversationId)?.messages,
  ],
  (messages): ChatMessage[] => sortMessagesChronologically(messages ?? []),
)

export function selectIncomingMessageByProviderId(
  state: ChatRootState,
  chatId: string,
  providerMessageId: string,
): ChatMessage | undefined {
  return selectConversationByChatId(state, chatId)?.messages.find(
    (message) =>
      message.direction === 'incoming' && message.providerMessageId === providerMessageId,
  )
}

export function selectConversationDraft(
  state: ChatRootState,
  conversationId: string | undefined,
): string {
  return selectConversationById(state, conversationId)?.draft ?? ''
}

export function selectConversationHasPendingSend(
  state: ChatRootState,
  conversationId: string | undefined,
): boolean {
  return (selectConversationById(state, conversationId)?.messages ?? []).some(
    (message) => message.direction === 'outgoing' && message.status === 'pending',
  )
}

export const selectConversationPreviewById = createSelector(
  [selectConversationMessages],
  (messages): ConversationPreview | undefined => {
    const lastMessage = messages.at(-1)
    if (!lastMessage) {
      return undefined
    }

    return {
      text: lastMessage.text.replace(/\s+/g, ' ').trim() || lastMessage.text,
      timestamp: lastMessage.timestamp,
    }
  },
)

function sortMessagesChronologically(messages: ChatMessage[]): ChatMessage[] {
  // Outgoing timestamps use local milliseconds; provider timestamps are whole seconds.
  // Compare at second precision and keep insertion order when the seconds match.
  return [...messages].sort(
    (left, right) => Math.floor(left.timestamp / 1000) - Math.floor(right.timestamp / 1000),
  )
}
