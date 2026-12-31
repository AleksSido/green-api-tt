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
  return state.chat.conversations.find((conversation) => conversation.phoneNumber === phoneNumber)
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
  [(state: ChatRootState, conversationId: string) => selectConversationById(state, conversationId)],
  (conversation): ConversationPreview | undefined => {
    const lastMessage = sortMessagesChronologically(conversation?.messages ?? []).at(-1)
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
  return [...messages].sort((left, right) => left.timestamp - right.timestamp)
}
