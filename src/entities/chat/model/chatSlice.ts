import { createSlice, nanoid, type PayloadAction } from '@reduxjs/toolkit'
import { sessionReset } from '@/shared/session/sessionReset'
import type {
  ChatMessage,
  ChatState,
  Conversation,
  NewConversationInput,
  OutgoingMessageError,
  OutgoingMessageStatus,
} from './types'

const initialState: ChatState = {
  conversations: [],
}

const chatSlice = createSlice({
  name: 'chat',
  initialState,
  reducers: {
    conversationAdded: {
      reducer(state, action: PayloadAction<Conversation>) {
        const existing = state.conversations.find(
          (conversation) => conversation.chatId === action.payload.chatId,
        )

        if (existing) {
          return
        }

        state.conversations.push(action.payload)
      },
      prepare(input: NewConversationInput) {
        const conversation: Conversation = {
          id: nanoid(),
          chatId: input.chatId,
          phoneNumber: input.phoneNumber,
          messages: [],
          draft: '',
        }

        if (input.username) {
          conversation.username = input.username
        }

        return { payload: conversation }
      },
    },
    draftChanged(state, action: PayloadAction<{ conversationId: string; draft: string }>) {
      const conversation = findConversation(state, action.payload.conversationId)
      if (!conversation) {
        return
      }

      conversation.draft = action.payload.draft
    },
    outgoingMessageQueued(
      state,
      action: PayloadAction<{ conversationId: string; message: ChatMessage }>,
    ) {
      const conversation = findConversation(state, action.payload.conversationId)
      if (!conversation) {
        return
      }

      if (conversation.messages.some((message) => message.id === action.payload.message.id)) {
        return
      }

      conversation.messages.push(action.payload.message)
    },
    outgoingMessageAccepted(
      state,
      action: PayloadAction<{
        conversationId: string
        messageId: string
        providerMessageId: string
      }>,
    ) {
      const message = findOutgoingMessage(
        state,
        action.payload.conversationId,
        action.payload.messageId,
      )

      if (!message || message.status !== 'pending') {
        return
      }

      message.status = 'accepted'
      message.providerMessageId = action.payload.providerMessageId
      delete message.error
    },
    outgoingMessageFailed(
      state,
      action: PayloadAction<{
        conversationId: string
        messageId: string
        status: Extract<OutgoingMessageStatus, 'failed' | 'uncertain'>
        error: OutgoingMessageError
      }>,
    ) {
      const message = findOutgoingMessage(
        state,
        action.payload.conversationId,
        action.payload.messageId,
      )

      if (!message || message.status !== 'pending') {
        return
      }

      message.status = action.payload.status
      message.error = action.payload.error
    },
    submittedDraftCleared(
      state,
      action: PayloadAction<{ conversationId: string; submittedText: string }>,
    ) {
      const conversation = findConversation(state, action.payload.conversationId)
      if (!conversation || conversation.draft !== action.payload.submittedText) {
        return
      }

      conversation.draft = ''
    },
  },
  extraReducers: (builder) => {
    builder.addCase(sessionReset, () => initialState)
  },
})

function findConversation(state: ChatState, conversationId: string): Conversation | undefined {
  return state.conversations.find((conversation) => conversation.id === conversationId)
}

function findOutgoingMessage(
  state: ChatState,
  conversationId: string,
  messageId: string,
): ChatMessage | undefined {
  const conversation = findConversation(state, conversationId)
  return conversation?.messages.find(
    (message) => message.id === messageId && message.direction === 'outgoing',
  )
}

export const {
  conversationAdded,
  draftChanged,
  outgoingMessageQueued,
  outgoingMessageAccepted,
  outgoingMessageFailed,
  submittedDraftCleared,
} = chatSlice.actions
export const chatReducer = chatSlice.reducer
