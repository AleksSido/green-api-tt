import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppDispatch, useAppStore } from '@/app/store/hooks'
import { useLazyCheckAccountQuery } from '@/shared/api/greenApi'
import {
  ACCOUNT_NOT_FOUND_MESSAGE,
  mapApiErrorToLookupError,
  mapLookupErrorMessage,
} from './lookupError'
import {
  selectExistingConversationByPhone,
  selectOrCreateConversation,
} from './selectOrCreateConversation'

export type RecipientLookupOutcome =
  | { kind: 'resolved'; conversationId: string }
  | { kind: 'error'; message: string }
  | { kind: 'cancelled' }

type LazyCheckAccountTrigger = ReturnType<typeof useLazyCheckAccountQuery>[0]
type LazyCheckAccountRequest = ReturnType<LazyCheckAccountTrigger>

export function useRecipientLookup() {
  const dispatch = useAppDispatch()
  const store = useAppStore()
  const [triggerCheckAccount] = useLazyCheckAccountQuery()
  const attemptRef = useRef(0)
  const requestRef = useRef<LazyCheckAccountRequest | null>(null)
  const pendingRef = useRef(false)
  const [isPending, setIsPending] = useState(false)

  useEffect(() => {
    return () => {
      invalidateAttempt()
      abortPendingRequest()
    }
  }, [])

  function invalidateAttempt() {
    attemptRef.current += 1
  }

  function abortPendingRequest() {
    const request = requestRef.current
    requestRef.current = null
    pendingRef.current = false
    request?.abort()
    request?.unsubscribe()
  }

  const cancel = useCallback(() => {
    invalidateAttempt()
    abortPendingRequest()
    setIsPending(false)
  }, [])

  function isCurrentLookup(attemptId: number, sessionAttemptId: string): boolean {
    if (attemptRef.current !== attemptId) {
      return false
    }

    const session = store.getState().session
    return session.status === 'connected' && session.attemptId === sessionAttemptId
  }

  async function lookup(phoneNumber: string): Promise<RecipientLookupOutcome> {
    if (pendingRef.current) {
      return { kind: 'cancelled' }
    }

    const existingId = dispatch(selectExistingConversationByPhone(phoneNumber))
    if (existingId) {
      return { kind: 'resolved', conversationId: existingId }
    }

    const session = store.getState().session
    if (session.status !== 'connected' || !session.attemptId) {
      return { kind: 'cancelled' }
    }

    const attemptId = attemptRef.current + 1
    attemptRef.current = attemptId
    const sessionAttemptId = session.attemptId
    pendingRef.current = true
    setIsPending(true)

    const request = triggerCheckAccount(phoneNumber)
    requestRef.current = request

    try {
      const result = await request

      if (!isCurrentLookup(attemptId, sessionAttemptId)) {
        return { kind: 'cancelled' }
      }

      if (result.error) {
        const errorCode = mapApiErrorToLookupError(result.error)
        if (!errorCode) {
          return { kind: 'cancelled' }
        }

        return { kind: 'error', message: mapLookupErrorMessage(errorCode) }
      }

      if (!result.data) {
        return { kind: 'error', message: mapLookupErrorMessage('unknown') }
      }

      if (!result.data.exist) {
        return { kind: 'error', message: ACCOUNT_NOT_FOUND_MESSAGE }
      }

      const resolution = dispatch(
        selectOrCreateConversation({
          chatId: result.data.chatId,
          phoneNumber,
          username: result.data.username,
        }),
      )

      if (!isCurrentLookup(attemptId, sessionAttemptId)) {
        return { kind: 'cancelled' }
      }

      if (resolution.kind === 'identityConflict') {
        return { kind: 'error', message: mapLookupErrorMessage('identityConflict') }
      }

      if (resolution.kind !== 'resolved') {
        return { kind: 'error', message: mapLookupErrorMessage('unknown') }
      }

      return { kind: 'resolved', conversationId: resolution.conversationId }
    } catch (error) {
      if (!isCurrentLookup(attemptId, sessionAttemptId)) {
        return { kind: 'cancelled' }
      }

      const errorCode = mapApiErrorToLookupError(error)
      if (!errorCode) {
        return { kind: 'cancelled' }
      }

      return { kind: 'error', message: mapLookupErrorMessage(errorCode) }
    } finally {
      if (requestRef.current === request) {
        request.unsubscribe()
        requestRef.current = null
      }

      if (attemptRef.current === attemptId) {
        pendingRef.current = false
        setIsPending(false)
      }
    }
  }

  return {
    isPending,
    lookup,
    cancel,
  }
}
