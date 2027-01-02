import { nanoid } from '@reduxjs/toolkit'
import type { AppDispatch, RootState } from '@/app/store/store'
import {
  selectConversationByChatId,
  selectIncomingMessageByProviderId,
} from '@/entities/chat/model/chatSelectors'
import { incomingTextReceived } from '@/entities/chat/model/chatSlice'
import { isSafeReceiptId } from '@/shared/api/greenApiClient'
import { resolveNormalizedNotification } from '@/shared/api/notification'
import {
  classifyPollingFailure,
  mapPausedFailureMessage,
  mapPollingFailureMessage,
  POLLING_MALFORMED_MESSAGE,
  POLLING_PAUSED_MESSAGE,
  POLLING_RECOVERING_MESSAGE,
  POLLING_RETRYING_MESSAGE,
  type PollingUiStatus,
} from './pollingError'
import {
  deleteNotificationOnce,
  receiveNotificationOnce,
  releaseRequestHolder,
  type DeleteOutcome,
  type ReceiveOutcome,
  type RequestHolder,
} from './pollingRequests'

export type PollingTimings = {
  minIdleGapMs: number
  initialBackoffMs: number
  maxBackoffMs: number
  reconcileDelayMs: number
  maxConsecutiveFailures: number
}

export const DEFAULT_POLLING_TIMINGS: PollingTimings = {
  minIdleGapMs: 1000,
  initialBackoffMs: 1000,
  maxBackoffMs: 30_000,
  reconcileDelayMs: 1000,
  maxConsecutiveFailures: 5,
}

export type PollingObservation =
  { kind: 'progress' } | { kind: 'malformed'; receiptId: number } | { kind: 'invalidate' }

type PollingLoopOptions = {
  dispatch: AppDispatch
  getState: () => RootState
  attemptId: string
  signal: AbortSignal
  timings?: Partial<PollingTimings>
  confirmedSkipReceiptId?: number
  onStatus?: (status: PollingUiStatus) => void
  onObservation?: (observation: PollingObservation) => void
}

export async function runNotificationPollingLoop(options: PollingLoopOptions): Promise<void> {
  const timings = { ...DEFAULT_POLLING_TIMINGS, ...options.timings }
  const confirmedSkipReceiptId = isSafeReceiptId(options.confirmedSkipReceiptId)
    ? options.confirmedSkipReceiptId
    : null
  let pendingReceiptId: number | null = confirmedSkipReceiptId
  let unresolvedAckReceiptId: number | null = null
  let skipRecoveryReceiptId: number | null = confirmedSkipReceiptId
  let ackReconcileFailures = 0
  let consecutiveFailures = 0
  const requestHolder: RequestHolder = { current: null }

  const isCurrentRun = () => isActiveSession(options.getState, options.attemptId, options.signal)

  const setStatus = (status: PollingUiStatus) => {
    if (isCurrentRun()) {
      options.onStatus?.(status)
    }
  }

  const observe = (observation: PollingObservation) => {
    if (isCurrentRun()) {
      options.onObservation?.(observation)
    }
  }

  const clearSkipRecovery = () => {
    skipRecoveryReceiptId = null
  }

  try {
    if (skipRecoveryReceiptId !== null) {
      setStatus({ kind: 'recovering', message: POLLING_RECOVERING_MESSAGE })
    }

    while (isCurrentRun()) {
      if (pendingReceiptId !== null) {
        let deleteOutcome: DeleteOutcome
        try {
          deleteOutcome = await deleteNotificationOnce({
            dispatch: options.dispatch,
            receiptId: pendingReceiptId,
            signal: options.signal,
            isCurrentRun,
            requestHolder,
          })
        } catch (error) {
          if (!isCurrentRun()) {
            return
          }

          // An unexpected abort while the run is still current is a transient failure.
          deleteOutcome =
            classifyPollingFailure(error) === 'aborted'
              ? { kind: 'transient' }
              : mapThrownDeleteFailure(error)
        }

        if (!isCurrentRun()) {
          return
        }

        if (deleteOutcome === 'aborted') {
          deleteOutcome = { kind: 'transient' }
        }

        if (deleteOutcome === 'deleted') {
          pendingReceiptId = null
          unresolvedAckReceiptId = null
          ackReconcileFailures = 0
          consecutiveFailures = 0
          clearSkipRecovery()
          observe({ kind: 'progress' })
          setStatus({ kind: 'ok' })
          continue
        }

        if (deleteOutcome === 'reconcile') {
          unresolvedAckReceiptId = pendingReceiptId
          pendingReceiptId = null
          await wait(timings.reconcileDelayMs, options.signal)
          continue
        }

        if (deleteOutcome.kind !== 'transient') {
          observe({ kind: 'invalidate' })
          clearSkipRecovery()
          setStatus({
            kind: 'paused',
            message: mapPausedFailureMessage(deleteOutcome.kind),
            canRetry: false,
          })
          return
        }

        consecutiveFailures += 1
        if (consecutiveFailures >= timings.maxConsecutiveFailures) {
          observe({ kind: 'invalidate' })
          clearSkipRecovery()
          setStatus({
            kind: 'paused',
            message: mapPausedFailureMessage(deleteOutcome.kind),
            canRetry: true,
          })
          return
        }

        setStatus({
          kind: 'retrying',
          message: mapPollingFailureMessage(deleteOutcome.kind),
        })
        await wait(backoffMs(consecutiveFailures, timings), options.signal)
        continue
      }

      const receiveStartedAt = Date.now()
      let receiveResult: ReceiveOutcome
      try {
        receiveResult = await receiveNotificationOnce({
          dispatch: options.dispatch,
          signal: options.signal,
          requestHolder,
        })
      } catch (error) {
        if (!isCurrentRun()) {
          return
        }

        receiveResult =
          classifyPollingFailure(error) === 'aborted'
            ? { kind: 'failed', failureKind: 'transient' }
            : { kind: 'failed', failureKind: classifyPollingFailure(error) }
      }

      if (!isCurrentRun()) {
        return
      }

      if (receiveResult.kind === 'aborted') {
        receiveResult = { kind: 'failed', failureKind: 'transient' }
      }

      if (receiveResult.kind === 'failed') {
        const failureKind = receiveResult.failureKind
        observe({ kind: 'invalidate' })
        clearSkipRecovery()
        if (
          failureKind === 'auth' ||
          failureKind === 'configuration' ||
          failureKind === 'unavailable'
        ) {
          setStatus({
            kind: 'paused',
            message: mapPausedFailureMessage(failureKind),
            canRetry: false,
          })
          return
        }

        consecutiveFailures += 1
        if (consecutiveFailures >= timings.maxConsecutiveFailures) {
          setStatus({
            kind: 'paused',
            message: mapPausedFailureMessage(failureKind),
            canRetry: true,
          })
          return
        }

        setStatus({
          kind: 'retrying',
          message: mapPollingFailureMessage(failureKind),
        })
        await wait(backoffMs(consecutiveFailures, timings), options.signal)
        continue
      }

      const receivedReceiptId =
        receiveResult.data.kind === 'notification' ? receiveResult.data.receiptId : null
      const repeatingUnresolvedAck =
        unresolvedAckReceiptId !== null && receivedReceiptId === unresolvedAckReceiptId

      if (repeatingUnresolvedAck) {
        ackReconcileFailures += 1
        if (ackReconcileFailures >= timings.maxConsecutiveFailures) {
          observe({ kind: 'invalidate' })
          clearSkipRecovery()
          setStatus({
            kind: 'paused',
            message: POLLING_PAUSED_MESSAGE,
            canRetry: true,
          })
          return
        }

        setStatus({
          kind: 'retrying',
          message: POLLING_RETRYING_MESSAGE,
        })
        await wait(backoffMs(ackReconcileFailures, timings), options.signal)
        if (!isCurrentRun()) {
          return
        }
      } else if (unresolvedAckReceiptId !== null) {
        unresolvedAckReceiptId = null
        ackReconcileFailures = 0
        if (skipRecoveryReceiptId !== null && receivedReceiptId !== skipRecoveryReceiptId) {
          clearSkipRecovery()
        }
      }

      consecutiveFailures = 0
      if (!repeatingUnresolvedAck && skipRecoveryReceiptId === null) {
        setStatus({ kind: 'ok' })
      }

      if (receiveResult.data.kind === 'idle') {
        observe({ kind: 'progress' })
        clearSkipRecovery()
        const elapsed = Date.now() - receiveStartedAt
        if (elapsed < timings.minIdleGapMs) {
          await wait(timings.minIdleGapMs - elapsed, options.signal)
        }
        continue
      }

      const classified = resolveNormalizedNotification(receiveResult.data.notification, {
        isKnownChatId: (chatId) => Boolean(selectConversationByChatId(options.getState(), chatId)),
      })

      if (!isCurrentRun()) {
        return
      }

      const receiptId = receiveResult.data.receiptId
      const recoveringSameMalformedReceipt =
        skipRecoveryReceiptId !== null &&
        receiptId === skipRecoveryReceiptId &&
        classified.kind === 'malformed'

      if (recoveringSameMalformedReceipt) {
        unresolvedAckReceiptId = receiptId
        pendingReceiptId = receiptId
        continue
      }

      if (classified.kind === 'malformed') {
        observe({ kind: 'malformed', receiptId })
        clearSkipRecovery()
        setStatus({
          kind: 'recoverable',
          message: POLLING_MALFORMED_MESSAGE,
          canSkip: false,
        })
        return
      }

      if (skipRecoveryReceiptId !== null && receiptId !== skipRecoveryReceiptId) {
        clearSkipRecovery()
      }

      if (classified.kind === 'incomingText') {
        const stored = storeIncomingText(options.dispatch, options.getState, classified.message)
        if (!stored) {
          observe({ kind: 'invalidate' })
          clearSkipRecovery()
          setStatus({
            kind: 'paused',
            message: POLLING_PAUSED_MESSAGE,
            canRetry: true,
          })
          return
        }
      }

      observe({ kind: 'progress' })
      pendingReceiptId = receiptId
    }
  } catch {
    if (!isCurrentRun()) {
      return
    }

    observe({ kind: 'invalidate' })
    setStatus({
      kind: 'paused',
      message: POLLING_PAUSED_MESSAGE,
      canRetry: true,
    })
  } finally {
    releaseRequestHolder(requestHolder)
  }
}

function storeIncomingText(
  dispatch: AppDispatch,
  getState: () => RootState,
  message: {
    chatId: string
    providerMessageId: string
    timestamp: number
    text: string
    username?: string
    phoneNumber?: string
  },
): boolean {
  dispatch(
    incomingTextReceived({
      chatId: message.chatId,
      conversationId: nanoid(),
      messageId: nanoid(),
      providerMessageId: message.providerMessageId,
      timestamp: message.timestamp,
      text: message.text,
      phoneNumber: message.phoneNumber,
      username: message.username,
    }),
  )

  return Boolean(
    selectIncomingMessageByProviderId(getState(), message.chatId, message.providerMessageId),
  )
}

function isActiveSession(
  getState: () => RootState,
  attemptId: string,
  signal: AbortSignal,
): boolean {
  if (signal.aborted) {
    return false
  }

  const session = getState().session
  return session.status === 'connected' && session.attemptId === attemptId
}

function backoffMs(attempt: number, timings: PollingTimings): number {
  const delay = timings.initialBackoffMs * 2 ** Math.max(0, attempt - 1)
  return Math.min(timings.maxBackoffMs, delay)
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError())
      return
    }

    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    function onAbort() {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      reject(createAbortError())
    }

    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function createAbortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

function mapThrownDeleteFailure(error: unknown): DeleteOutcome {
  const failureKind = classifyPollingFailure(error)
  if (
    failureKind === 'auth' ||
    failureKind === 'configuration' ||
    failureKind === 'unavailable' ||
    failureKind === 'transient'
  ) {
    return { kind: failureKind }
  }

  return { kind: 'transient' }
}
