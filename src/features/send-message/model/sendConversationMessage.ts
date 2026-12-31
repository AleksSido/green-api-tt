import { nanoid } from '@reduxjs/toolkit'
import type { AppDispatch, AppThunk, RootState } from '@/app/store/store'
import {
  selectConversationById,
  selectConversationHasPendingSend,
} from '@/entities/chat/model/chatSelectors'
import {
  outgoingMessageAccepted,
  outgoingMessageFailed,
  outgoingMessageQueued,
  submittedDraftCleared,
} from '@/entities/chat/model/chatSlice'
import { greenApi } from '@/shared/api/greenApi'
import { isSendableMessage } from '@/shared/lib/messageText'
import { resolveSettledSendFailure } from './sendError'

export function sendConversationMessage(conversationId: string): AppThunk<Promise<void>> {
  return async (dispatch, getState) => {
    const session = getState().session
    if (session.status !== 'connected' || !session.attemptId) {
      return
    }

    const conversation = selectConversationById(getState(), conversationId)
    if (!conversation) {
      return
    }

    if (selectConversationHasPendingSend(getState(), conversationId)) {
      return
    }

    const submittedText = conversation.draft
    if (!isSendableMessage(submittedText)) {
      return
    }

    const attemptId = session.attemptId
    const providerChatId = conversation.chatId
    const localMessageId = nanoid()

    dispatch(
      outgoingMessageQueued({
        conversationId,
        message: {
          id: localMessageId,
          timestamp: Date.now(),
          direction: 'outgoing',
          text: submittedText,
          status: 'pending',
        },
      }),
    )

    const request = dispatch(
      greenApi.endpoints.sendMessage.initiate({
        chatId: providerChatId,
        message: submittedText,
      }),
    )

    try {
      const result = await request

      if (!canCommitSendResult(getState, attemptId, conversationId, localMessageId)) {
        return
      }

      if (result.error) {
        commitSendFailure(dispatch, conversationId, localMessageId, result.error)
        return
      }

      if (!result.data?.idMessage) {
        dispatch(
          outgoingMessageFailed({
            conversationId,
            messageId: localMessageId,
            status: 'uncertain',
            error: 'invalidResponse',
          }),
        )
        return
      }

      dispatch(
        outgoingMessageAccepted({
          conversationId,
          messageId: localMessageId,
          providerMessageId: result.data.idMessage,
        }),
      )
      dispatch(
        submittedDraftCleared({
          conversationId,
          submittedText,
        }),
      )
    } catch (error) {
      if (!canCommitSendResult(getState, attemptId, conversationId, localMessageId)) {
        return
      }

      commitSendFailure(dispatch, conversationId, localMessageId, error)
    } finally {
      request.reset()
    }
  }
}

function commitSendFailure(
  dispatch: AppDispatch,
  conversationId: string,
  messageId: string,
  error: unknown,
) {
  const failure = resolveSettledSendFailure(error)
  dispatch(
    outgoingMessageFailed({
      conversationId,
      messageId,
      status: failure.status,
      error: failure.error,
    }),
  )
}

function canCommitSendResult(
  getState: () => RootState,
  attemptId: string,
  conversationId: string,
  messageId: string,
): boolean {
  const state = getState()
  if (state.session.status !== 'connected' || state.session.attemptId !== attemptId) {
    return false
  }

  const conversation = selectConversationById(state, conversationId)
  return Boolean(conversation?.messages.some((message) => message.id === messageId))
}
