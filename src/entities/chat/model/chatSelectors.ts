import type { ChatState, Conversation } from './types'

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
