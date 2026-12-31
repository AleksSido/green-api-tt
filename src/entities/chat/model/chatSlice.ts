import { createSlice, nanoid, type PayloadAction } from '@reduxjs/toolkit'
import { sessionReset } from '@/shared/session/sessionReset'
import type { ChatState, Conversation, NewConversationInput } from './types'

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
        }

        if (input.username) {
          conversation.username = input.username
        }

        return { payload: conversation }
      },
    },
  },
  extraReducers: (builder) => {
    builder.addCase(sessionReset, () => initialState)
  },
})

export const { conversationAdded } = chatSlice.actions
export const chatReducer = chatSlice.reducer
