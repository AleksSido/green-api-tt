export type MessageDirection = 'outgoing' | 'incoming'

export type OutgoingMessageStatus = 'pending' | 'accepted' | 'failed' | 'uncertain'

export type OutgoingMessageError =
  | 'invalidInput'
  | 'accessDenied'
  | 'rateLimited'
  | 'serviceUnavailable'
  | 'network'
  | 'timeout'
  | 'invalidResponse'
  | 'clientUnavailable'
  | 'unknown'

export type ChatMessage = {
  id: string
  providerMessageId?: string
  timestamp: number
  direction: MessageDirection
  text: string
  status?: OutgoingMessageStatus
  error?: OutgoingMessageError
}

export type Conversation = {
  id: string
  chatId: string
  phoneNumber?: string
  username?: string
  messages: ChatMessage[]
  draft: string
}

export type ChatState = {
  conversations: Conversation[]
  conflictedPhoneNumbers: string[]
}

export type NewConversationInput = {
  chatId: string
  phoneNumber: string
  username?: string
}

export type IncomingTextInput = {
  chatId: string
  conversationId: string
  messageId: string
  providerMessageId: string
  timestamp: number
  text: string
  phoneNumber?: string
  username?: string
}

export type ConversationPreview = {
  text: string
  timestamp: number
}
