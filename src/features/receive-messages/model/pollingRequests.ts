import type { AppDispatch } from '@/app/store/store'
import { greenApi } from '@/shared/api/greenApi'
import { isSafeReceiptId } from '@/shared/api/greenApiClient'
import { isNormalizedNotification } from '@/shared/api/notification'
import type { ReceiveNotificationResponse } from '@/shared/api/types'
import { classifyPollingFailure, type PollingFailureKind } from './pollingError'

export type MutationHandle = {
  abort: () => void
  reset: () => void
}

export type RequestHolder = {
  current: MutationHandle | null
}

export type ReceiveOutcome =
  | { kind: 'ok'; data: ReceiveNotificationResponse }
  | { kind: 'failed'; failureKind: PollingFailureKind }
  | { kind: 'aborted' }

export type DeleteOutcome =
  | 'deleted'
  | 'reconcile'
  | 'aborted'
  | { kind: 'transient' | 'auth' | 'configuration' | 'unavailable' }

export async function receiveNotificationOnce(options: {
  dispatch: AppDispatch
  signal: AbortSignal
  requestHolder: RequestHolder
}): Promise<ReceiveOutcome> {
  if (options.signal.aborted) {
    return { kind: 'aborted' }
  }

  const request = options.dispatch(greenApi.endpoints.receiveNotification.initiate())
  const result = await executeMutationRequest({
    request,
    signal: options.signal,
    requestHolder: options.requestHolder,
  })

  if (result.kind !== 'ok') {
    return result
  }

  if (!isRecord(result.value) || !isReceiveData(result.value.data)) {
    return { kind: 'failed', failureKind: 'transient' }
  }

  return { kind: 'ok', data: result.value.data }
}

export async function deleteNotificationOnce(options: {
  dispatch: AppDispatch
  receiptId: number
  signal: AbortSignal
  isCurrentRun: () => boolean
  requestHolder: RequestHolder
}): Promise<DeleteOutcome> {
  if (!options.isCurrentRun()) {
    return 'aborted'
  }

  if (!isSafeReceiptId(options.receiptId)) {
    return { kind: 'transient' }
  }

  const request = options.dispatch(
    greenApi.endpoints.deleteNotification.initiate(options.receiptId),
  )
  const result = await executeMutationRequest({
    request,
    signal: options.signal,
    requestHolder: options.requestHolder,
    isCurrentRun: options.isCurrentRun,
  })

  if (result.kind === 'aborted') {
    return 'aborted'
  }

  if (result.kind === 'failed') {
    return mapDeleteFailure(result.failureKind)
  }

  if (!isRecord(result.value) || !isDeleteData(result.value.data)) {
    return { kind: 'transient' }
  }

  return result.value.data.result ? 'deleted' : 'reconcile'
}

export function releaseRequestHolder(requestHolder: RequestHolder): void {
  requestHolder.current?.abort()
  requestHolder.current?.reset()
  requestHolder.current = null
}

async function executeMutationRequest(options: {
  request: MutationHandle & PromiseLike<unknown>
  signal: AbortSignal
  requestHolder: RequestHolder
  isCurrentRun?: () => boolean
}): Promise<
  | { kind: 'ok'; value: unknown }
  | { kind: 'failed'; failureKind: PollingFailureKind }
  | { kind: 'aborted' }
> {
  options.requestHolder.current = options.request
  const unbindAbort = bindRequestAbort(options.signal, options.request)

  try {
    const result: unknown = await options.request
    if (options.signal.aborted || options.isCurrentRun?.() === false || isAbortedResult(result)) {
      return { kind: 'aborted' }
    }

    if (isErrorResult(result)) {
      return { kind: 'failed', failureKind: classifyPollingFailure(result.error) }
    }

    return { kind: 'ok', value: result }
  } catch (error) {
    if (
      options.signal.aborted ||
      options.isCurrentRun?.() === false ||
      classifyPollingFailure(error) === 'aborted'
    ) {
      return { kind: 'aborted' }
    }

    return { kind: 'failed', failureKind: classifyPollingFailure(error) }
  } finally {
    unbindAbort()
    options.request.reset()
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

function mapDeleteFailure(failureKind: PollingFailureKind): DeleteOutcome {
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
    isSafeReceiptId(value.receiptId) &&
    isNormalizedNotification(value.notification)
  )
}

function isDeleteData(value: unknown): value is { result: boolean } {
  return isRecord(value) && typeof value.result === 'boolean'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
