export type Conversation = {
  id: string
  chatId: string
  phoneNumber: string
  username?: string
}

export type ChatState = {
  conversations: Conversation[]
}

export type NewConversationInput = {
  chatId: string
  phoneNumber: string
  username?: string
}
