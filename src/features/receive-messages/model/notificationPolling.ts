import { nanoid } from '@reduxjs/toolkit'
import type { AppDispatch, RootState } from '@/app/store/store'
import {
  selectConversationByChatId,
  selectIncomingMessageByProviderId,
} from '@/entities/chat/model/chatSelectors'
import { incomingTextReceived } from '@/entities/chat/model/chatSlice'
import { greenApi } from '@/shared/api/greenApi'
import { isNormalizedNotification, resolveNormalizedNotification } from '@/shared/api/notification'
import type { ReceiveNotificationResponse } from '@/shared/api/types'
import {
  classifyPollingFailure,
  mapPollingFailureMessage,
  POLLING_PAUSED_MESSAGE,
  POLLING_RETRYING_MESSAGE,
  type PollingUiStatus,
} from './pollingError'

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

type PollingLoopOptions = {
  dispatch: AppDispatch
  getState: () => RootState
  attemptId: string
  signal: AbortSignal
  timings?: Partial<PollingTimings>
  onStatus?: (status: PollingUiStatus) => void
}

type MutationHandle = {
  abort: () => void
  reset: () => void
}

type RequestHolder = {
  current: MutationHandle | null
}

export async function runNotificationPollingLoop(options: PollingLoopOptions): Promise<void> {
  const timings = { ...DEFAULT_POLLING_TIMINGS, ...options.timings }
  let pendingReceiptId: number | null = null
  let unresolvedAckReceiptId: number | null = null
  let ackReconcileFailures = 0
  let consecutiveFailures = 0
  const requestHolder: RequestHolder = { current: null }

  const isCurrentRun = () => isActiveSession(options.getState, options.attemptId, options.signal)

  const setStatus = (status: PollingUiStatus) => {
    if (isCurrentRun()) {
      options.onStatus?.(status)
    }
  }

  try {
    while (isCurrentRun()) {
      if (pendingReceiptId !== null) {
        const deleteOutcome = await acknowledgeReceipt({
          dispatch: options.dispatch,
          receiptId: pendingReceiptId,
          signal: options.signal,
          isCurrentRun,
          requestHolder,
        })

        if (!isCurrentRun() || deleteOutcome === 'aborted') {
          return
        }

        if (deleteOutcome === 'deleted') {
          pendingReceiptId = null
          unresolvedAckReceiptId = null
          ackReconcileFailures = 0
          consecutiveFailures = 0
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
          setStatus({
            kind: 'paused',
            message: mapPollingFailureMessage(deleteOutcome.kind),
            canRetry: false,
          })
          return
        }

        consecutiveFailures += 1
        if (consecutiveFailures >= timings.maxConsecutiveFailures) {
          setStatus({
            kind: 'paused',
            message: mapPollingFailureMessage(deleteOutcome.kind),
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
      const receiveResult = await receiveOnce({
        ...options,
        requestHolder,
      })

      if (!isCurrentRun() || receiveResult.kind === 'aborted') {
        return
      }

      if (receiveResult.kind === 'failed') {
        const failureKind = receiveResult.failureKind
        if (
          failureKind === 'auth' ||
          failureKind === 'configuration' ||
          failureKind === 'unavailable'
        ) {
          setStatus({
            kind: 'paused',
            message: mapPollingFailureMessage(failureKind),
            canRetry: false,
          })
          return
        }

        consecutiveFailures += 1
        if (consecutiveFailures >= timings.maxConsecutiveFailures) {
          setStatus({
            kind: 'paused',
            message: mapPollingFailureMessage(failureKind),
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
      }

      consecutiveFailures = 0
      if (!repeatingUnresolvedAck) {
        setStatus({ kind: 'ok' })
      }

      if (receiveResult.data.kind === 'idle') {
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

      if (classified.kind === 'malformed') {
        setStatus({
          kind: 'paused',
          message: POLLING_PAUSED_MESSAGE,
          canRetry: true,
        })
        return
      }

      if (classified.kind === 'incomingText') {
        const stored = storeIncomingText(options.dispatch, options.getState, classified.message)
        if (!stored) {
          setStatus({
            kind: 'paused',
            message: POLLING_PAUSED_MESSAGE,
            canRetry: true,
          })
          return
        }
      }

      pendingReceiptId = receiveResult.data.receiptId
    }
  } catch (error) {
    if (!isCurrentRun() || classifyPollingFailure(error) === 'aborted') {
      return
    }

    setStatus({
      kind: 'paused',
      message: POLLING_PAUSED_MESSAGE,
      canRetry: true,
    })
  } finally {
    requestHolder.current?.abort()
    requestHolder.current?.reset()
    requestHolder.current = null
  }
}

async function receiveOnce(options: {
  dispatch: AppDispatch
  signal: AbortSignal
  requestHolder: RequestHolder
}): Promise<
  | { kind: 'ok'; data: ReceiveNotificationResponse }
  | { kind: 'failed'; failureKind: ReturnType<typeof classifyPollingFailure> }
  | { kind: 'aborted' }
> {
  if (options.signal.aborted) {
    return { kind: 'aborted' }
  }

  const request = options.dispatch(greenApi.endpoints.receiveNotification.initiate())
  options.requestHolder.current = request
  const unbindAbort = bindRequestAbort(options.signal, request)

  try {
    const result: unknown = await request
    if (options.signal.aborted || isAbortedResult(result)) {
      return { kind: 'aborted' }
    }

    if (isErrorResult(result)) {
      return { kind: 'failed', failureKind: classifyPollingFailure(result.error) }
    }

    if (!isRecord(result) || !isReceiveData(result.data)) {
      return { kind: 'failed', failureKind: 'transient' }
    }

    return { kind: 'ok', data: result.data }
  } catch (error) {
    if (options.signal.aborted || classifyPollingFailure(error) === 'aborted') {
      return { kind: 'aborted' }
    }

    return { kind: 'failed', failureKind: classifyPollingFailure(error) }
  } finally {
    unbindAbort()
    request.reset()
    options.requestHolder.current = null
  }
}

async function acknowledgeReceipt(options: {
  dispatch: AppDispatch
  receiptId: number
  signal: AbortSignal
  isCurrentRun: () => boolean
  requestHolder: RequestHolder
}): Promise<
  | 'deleted'
  | 'reconcile'
  | 'aborted'
  | { kind: 'transient' | 'auth' | 'configuration' | 'unavailable' }
> {
  if (!options.isCurrentRun()) {
    return 'aborted'
  }

  const request = options.dispatch(
    greenApi.endpoints.deleteNotification.initiate(options.receiptId),
  )
  options.requestHolder.current = request
  const unbindAbort = bindRequestAbort(options.signal, request)

  try {
    const result: unknown = await request
    if (!options.isCurrentRun() || options.signal.aborted || isAbortedResult(result)) {
      return 'aborted'
    }

    if (isErrorResult(result)) {
      const failureKind = classifyPollingFailure(result.error)
      if (failureKind === 'aborted') {
        return 'aborted'
      }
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

    if (!isRecord(result) || !isDeleteData(result.data)) {
      return { kind: 'transient' }
    }

    return result.data.result ? 'deleted' : 'reconcile'
  } catch (error) {
    if (!options.isCurrentRun() || classifyPollingFailure(error) === 'aborted') {
      return 'aborted'
    }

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
  } finally {
    unbindAbort()
    request.reset()
    options.requestHolder.current = null
  }
}

function bindRequestAbort(signal: AbortSignal, request: MutationHandle): () => void {
  const abortRequest = () => {
    request.abort()
  }

  if (signal.aborted) {
    abortRequest()
    return () => undefined
  }

  signal.addEventListener('abort', abortRequest)
  return () => {
    signal.removeEventListener('abort', abortRequest)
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

function isAbortedResult(result: unknown): boolean {
  return isErrorResult(result) && classifyPollingFailure(result.error) === 'aborted'
}

function isErrorResult(result: unknown): result is { error: unknown } {
  return isRecord(result) && 'error' in result && result.error !== undefined
}

function isReceiveData(value: unknown): value is ReceiveNotificationResponse {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    return false
  }

  if (value.kind === 'idle') {
    return true
  }

  return (
    value.kind === 'notification' &&
    typeof value.receiptId === 'number' &&
    Number.isSafeInteger(value.receiptId) &&
    isNormalizedNotification(value.notification)
  )
}

function isDeleteData(value: unknown): value is { result: boolean } {
  return isRecord(value) && typeof value.result === 'boolean'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
