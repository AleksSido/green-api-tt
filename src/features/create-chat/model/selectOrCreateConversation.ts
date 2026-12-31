import type { AppThunk } from '@/app/store/store'
import {
  selectConversationByChatId,
  selectConversationByPhoneNumber,
} from '@/entities/chat/model/chatSelectors'
import { conversationAdded } from '@/entities/chat/model/chatSlice'
import type { NewConversationInput } from '@/entities/chat/model/types'

export function selectOrCreateConversation(input: NewConversationInput): AppThunk<string | null> {
  return (dispatch, getState) => {
    const existingByPhone = selectConversationByPhoneNumber(getState(), input.phoneNumber)
    if (existingByPhone) {
      return existingByPhone.id
    }

    const existingByChatId = selectConversationByChatId(getState(), input.chatId)
    if (existingByChatId) {
      return existingByChatId.id
    }

    dispatch(conversationAdded(input))

    return selectConversationByChatId(getState(), input.chatId)?.id ?? null
  }
}

export function selectExistingConversationByPhone(phoneNumber: string): AppThunk<string | null> {
  return (_dispatch, getState) => {
    return selectConversationByPhoneNumber(getState(), phoneNumber)?.id ?? null
  }
}
