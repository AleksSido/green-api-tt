import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import type { ClientManager } from './clientManager'
import type { ApiError, InstanceStateResponse } from './types'

export const greenApi = createApi({
  reducerPath: 'greenApi',
  baseQuery: fakeBaseQuery<ApiError>(),
  endpoints: (builder) => ({
    getStateInstance: builder.query<InstanceStateResponse, void>({
      keepUnusedDataFor: 0,
      async queryFn(_queryArg, api) {
        try {
          const clientManager = readClientManager(api.extra)
          const client = clientManager?.getClient() ?? null

          if (!client) {
            return { error: { kind: 'clientUnavailable' } }
          }

          const data = await client.getStateInstance(api.signal)
          return { data }
        } catch (error) {
          return { error: sanitizeApiError(error, api.signal) }
        }
      },
    }),
  }),
})

function readClientManager(extra: unknown): ClientManager | null {
  if (!isRecord(extra) || !isClientManager(extra.clientManager)) {
    return null
  }

  return extra.clientManager
}

function isClientManager(value: unknown): value is ClientManager {
  return (
    isRecord(value) &&
    typeof value.initialize === 'function' &&
    typeof value.getClient === 'function' &&
    typeof value.clear === 'function'
  )
}

function sanitizeApiError(error: unknown, signal: AbortSignal): ApiError {
  if (signal.aborted || isAbortError(error)) {
    return { kind: 'aborted' }
  }

  if (!isRecord(error) || typeof error.kind !== 'string') {
    return { kind: 'unknown' }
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

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
