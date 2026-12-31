import type { OutgoingMessageError, OutgoingMessageStatus } from '@/entities/chat/model/types'
import type { ApiError } from '@/shared/api/types'

export type SettledSendFailure = {
  status: Extract<OutgoingMessageStatus, 'failed' | 'uncertain'>
  error: OutgoingMessageError
}

export function resolveSettledSendFailure(error: unknown): SettledSendFailure {
  const apiError = readApiError(error)

  if (isAbortedSendError(error) || !apiError || apiError.kind === 'unknown') {
    // Abort or an unrecognized shape cannot confirm whether the provider accepted the message.
    return { status: 'uncertain', error: 'unknown' }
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
  const apiError = readApiError(error)

  if (!apiError || apiError.kind === 'aborted') {
    return null
  }

  switch (apiError.kind) {
    case 'invalidInput':
      return 'invalidInput'
    case 'network':
      return 'network'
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
  return error === 'network' || error === 'invalidResponse'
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

function isAbortedSendError(error: unknown): boolean {
  return isAbortLike(error) || readApiError(error)?.kind === 'aborted'
}

function isAbortLike(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError') ||
    (isRecord(error) && error.name === 'AbortError')
  )
}

function readApiError(error: unknown): ApiError | null {
  if (!isRecord(error) || typeof error.kind !== 'string') {
    return null
  }

  switch (error.kind) {
    case 'invalidInput':
    case 'aborted':
    case 'network':
    case 'invalidResponse':
    case 'clientUnavailable':
    case 'unknown':
      return { kind: error.kind }
    case 'http':
      if (typeof error.status === 'number' && Number.isInteger(error.status)) {
        return { kind: 'http', status: error.status }
      }
      return { kind: 'unknown' }
    default:
      return { kind: 'unknown' }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
