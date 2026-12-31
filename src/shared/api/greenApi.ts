import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query/react'
import type { BaseQueryApi } from '@reduxjs/toolkit/query'
import type { ClientManager } from './clientManager'
import type { GreenApiClient } from './greenApiClient'
import type {
  ApiError,
  CheckAccountResponse,
  DeleteNotificationResponse,
  InstanceStateResponse,
  ReceiveNotificationResponse,
  SendMessageRequest,
  SendMessageResponse,
} from './types'

export const greenApi = createApi({
  reducerPath: 'greenApi',
  baseQuery: fakeBaseQuery<ApiError>(),
  endpoints: (builder) => ({
    getStateInstance: builder.query<InstanceStateResponse, void>({
      keepUnusedDataFor: 0,
      async queryFn(_queryArg, api) {
        return runClientQuery(api, (client) => client.getStateInstance(api.signal))
      },
    }),
    checkAccount: builder.query<CheckAccountResponse, string>({
      keepUnusedDataFor: 0,
      async queryFn(phoneNumber, api) {
        return runClientQuery(api, (client) => client.checkAccount(phoneNumber, api.signal))
      },
    }),
    sendMessage: builder.mutation<SendMessageResponse, SendMessageRequest>({
      async queryFn({ chatId, message }, api) {
        return runClientQuery(api, (client) => client.sendMessage({ chatId, message }, api.signal))
      },
    }),
    receiveNotification: builder.mutation<ReceiveNotificationResponse, void>({
      async queryFn(_arg, api) {
        return runClientQuery(api, (client) => client.receiveNotification(api.signal))
      },
    }),
    deleteNotification: builder.mutation<DeleteNotificationResponse, number>({
      async queryFn(receiptId, api) {
        return runClientQuery(api, (client) => client.deleteNotification(receiptId, api.signal))
      },
    }),
  }),
})

export const { useLazyCheckAccountQuery } = greenApi

async function runClientQuery<T>(
  api: Pick<BaseQueryApi, 'extra' | 'signal'>,
  execute: (client: GreenApiClient) => Promise<T>,
): Promise<{ data: T } | { error: ApiError }> {
  try {
    const clientManager = readClientManager(api.extra)
    const client = clientManager?.getClient() ?? null

    if (!client) {
      return { error: { kind: 'clientUnavailable' } }
    }

    const data = await execute(client)
    return { data }
  } catch (error) {
    return { error: sanitizeApiError(error, api.signal) }
  }
}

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
