import type { ApiError } from './types'

const API_ERROR_KINDS = [
  'invalidInput',
  'aborted',
  'timeout',
  'network',
  'invalidResponse',
  'clientUnavailable',
  'unknown',
] as const

type ApiErrorKindWithoutHttp = (typeof API_ERROR_KINDS)[number]

export function normalizeApiError(error: unknown): ApiError {
  if (isRecord(error) && typeof error.kind === 'string') {
    if (isApiErrorKindWithoutHttp(error.kind)) {
      return { kind: error.kind }
    }

    if (error.kind === 'http') {
      if (isHttpStatus(error.status)) {
        return { kind: 'http', status: error.status }
      }

      return { kind: 'unknown' }
    }
  }

  if (isAbortError(error)) {
    return { kind: 'aborted' }
  }

  return { kind: 'unknown' }
}

export function sanitizeApiError(error: unknown, signal?: AbortSignal): ApiError {
  const normalized = normalizeApiError(error)

  // Keep a transport-mapped timeout even if the caller later aborts the same attempt.
  if (normalized.kind !== 'unknown') {
    return normalized
  }

  if (signal?.aborted || isAbortError(error)) {
    return { kind: 'aborted' }
  }

  return { kind: 'unknown' }
}

export function isAbortError(error: unknown): boolean {
  if (isRecord(error) && error.kind === 'aborted') {
    return true
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return true
  }

  if (error instanceof Error && error.name === 'AbortError') {
    return true
  }

  // RTK Query serializes thrown AbortError values into plain objects.
  return isRecord(error) && error.name === 'AbortError'
}

export function isHttpStatus(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}

function isApiErrorKindWithoutHttp(value: string): value is ApiErrorKindWithoutHttp {
  return (API_ERROR_KINDS as readonly string[]).includes(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
