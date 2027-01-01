import type { AppThunk } from '@/app/store/store'
import {
  selectConversationByChatId,
  selectConversationsByPhoneNumber,
  selectIsPhoneNumberConflicted,
} from '@/entities/chat/model/chatSelectors'
import {
  conversationAdded,
  phoneIdentityConflictCleared,
  phoneIdentityConflictRecorded,
} from '@/entities/chat/model/chatSlice'
import type { Conversation, NewConversationInput } from '@/entities/chat/model/types'

export type ConversationResolution =
  | { kind: 'resolved'; conversationId: string }
  | { kind: 'identityConflict' }
  | { kind: 'unavailable' }

export function selectOrCreateConversation(
  input: NewConversationInput,
): AppThunk<ConversationResolution> {
  return (dispatch, getState) => {
    const conversationsByPhone = selectConversationsByPhoneNumber(getState(), input.phoneNumber)
    // Recheck after lookup: the phone may now belong to a different provider chat.
    // Do not merge identities, create a second phone mapping or open that other chat.
    if (hasAmbiguousPhoneMapping(conversationsByPhone, input.chatId)) {
      dispatch(phoneIdentityConflictRecorded(input.phoneNumber))
      return { kind: 'identityConflict' }
    }

    const existingByChatId = selectConversationByChatId(getState(), input.chatId)
    dispatch(conversationAdded(input))

    const resolved =
      existingByChatId ?? selectConversationByChatId(getState(), input.chatId) ?? undefined
    if (!resolved) {
      return { kind: 'unavailable' }
    }

    const conversationsByPhoneAfter = selectConversationsByPhoneNumber(
      getState(),
      input.phoneNumber,
    )
    if (hasAmbiguousPhoneMapping(conversationsByPhoneAfter, input.chatId)) {
      dispatch(phoneIdentityConflictRecorded(input.phoneNumber))
      return { kind: 'identityConflict' }
    }

    // A fresh lookup confirmed one local conversation for this phone.
    if (selectIsPhoneNumberConflicted(getState(), input.phoneNumber)) {
      dispatch(phoneIdentityConflictCleared(input.phoneNumber))
    }

    return { kind: 'resolved', conversationId: resolved.id }
  }
}

export function selectExistingConversationByPhone(phoneNumber: string): AppThunk<string | null> {
  return (_dispatch, getState) => {
    if (selectIsPhoneNumberConflicted(getState(), phoneNumber)) {
      return null
    }

    const matches = selectConversationsByPhoneNumber(getState(), phoneNumber)
    if (matches.length !== 1) {
      return null
    }

    return matches[0]?.id ?? null
  }
}

function hasAmbiguousPhoneMapping(conversationsByPhone: Conversation[], chatId: string): boolean {
  if (conversationsByPhone.length > 1) {
    return true
  }

  const existingByPhone = conversationsByPhone[0]
  return Boolean(existingByPhone && existingByPhone.chatId !== chatId)
}
