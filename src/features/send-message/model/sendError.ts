import type { OutgoingMessageError, OutgoingMessageStatus } from '@/entities/chat/model/types'
import { isAbortError, normalizeApiError } from '@/shared/api/apiError'
import type { ApiError } from '@/shared/api/types'

export type SettledSendFailure = {
  status: Extract<OutgoingMessageStatus, 'failed' | 'uncertain'>
  error: OutgoingMessageError
}

export function resolveSettledSendFailure(error: unknown): SettledSendFailure {
  if (error == null) {
    return { status: 'uncertain', error: 'unknown' }
  }

  const apiError = readSendApiError(error)

  if (isAbortedSendError(error, apiError) || apiError.kind === 'unknown') {
    // Abort or an unrecognized shape cannot confirm whether the provider accepted the message.
    return { status: 'uncertain', error: 'unknown' }
  }

  if (apiError.kind === 'http') {
    return {
      status: isUncertainHttpStatus(apiError.status) ? 'uncertain' : 'failed',
      error: mapHttpStatusToSendError(apiError.status),
    }
  }

  const sendError = mapApiErrorToSendError(error)
  if (!sendError) {
    return { status: 'uncertain', error: 'unknown' }
  }

  return {
    status: isUncertainSendError(sendError) ? 'uncertain' : 'failed',
    error: sendError,
  }
}

export function mapApiErrorToSendError(error: unknown): OutgoingMessageError | null {
  if (error == null) {
    return null
  }

  const apiError = readSendApiError(error)

  if (apiError.kind === 'aborted' || (isAbortError(error) && apiError.kind !== 'timeout')) {
    return null
  }

  switch (apiError.kind) {
    case 'invalidInput':
      return 'invalidInput'
    case 'network':
      return 'network'
    case 'timeout':
      return 'timeout'
    case 'invalidResponse':
      return 'invalidResponse'
    case 'clientUnavailable':
      return 'clientUnavailable'
    case 'http':
      return mapHttpStatusToSendError(apiError.status)
    case 'unknown':
      return 'unknown'
    default:
      return 'unknown'
  }
}

export function isUncertainSendError(error: OutgoingMessageError): boolean {
  return error === 'network' || error === 'timeout' || error === 'invalidResponse'
}

function mapHttpStatusToSendError(status: number): OutgoingMessageError {
  if (status === 401 || status === 403) {
    return 'accessDenied'
  }

  if (status === 429) {
    return 'rateLimited'
  }

  if (status >= 500) {
    return 'serviceUnavailable'
  }

  return 'unknown'
}

function isUncertainHttpStatus(status: number): boolean {
  if (status === 408 || status >= 500) {
    return true
  }

  // Other 4xx responses establish that the provider rejected the send.
  if (status >= 400 && status < 500) {
    return false
  }

  return true
}

function isAbortedSendError(error: unknown, apiError: ApiError): boolean {
  if (apiError.kind === 'timeout') {
    return false
  }

  return isAbortError(error) || apiError.kind === 'aborted'
}

function readSendApiError(error: unknown): ApiError {
  return normalizeApiError(error)
}
