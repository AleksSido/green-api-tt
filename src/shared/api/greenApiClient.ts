import {
  countMessageCharacters,
  isBlankMessage,
  MAX_MESSAGE_CHARACTERS,
} from '@/shared/lib/messageText'
import type {
  ApiError,
  CheckAccountResponse,
  Credentials,
  InstanceState,
  InstanceStateResponse,
  SendMessageRequest,
  SendMessageResponse,
} from './types'

const GREEN_API_ORIGIN = 'https://api.green-api.com'

export type GreenApiClient = {
  getStateInstance: (signal?: AbortSignal) => Promise<InstanceStateResponse>
  checkAccount: (phoneNumber: string, signal?: AbortSignal) => Promise<CheckAccountResponse>
  sendMessage: (input: SendMessageRequest, signal?: AbortSignal) => Promise<SendMessageResponse>
}

export function createGreenApiClient(credentials: Credentials): GreenApiClient {
  const idInstance = credentials.idInstance.trim()
  const apiTokenInstance = credentials.apiTokenInstance.trim()

  return {
    getStateInstance(signal?: AbortSignal) {
      return getStateInstance(idInstance, apiTokenInstance, signal)
    },
    checkAccount(phoneNumber: string, signal?: AbortSignal) {
      return checkAccount(idInstance, apiTokenInstance, phoneNumber, signal)
    },
    sendMessage(input: SendMessageRequest, signal?: AbortSignal) {
      return sendMessage(idInstance, apiTokenInstance, input, signal)
    },
  }
}

async function getStateInstance(
  idInstance: string,
  apiTokenInstance: string,
  signal?: AbortSignal,
): Promise<InstanceStateResponse> {
  const payload = await requestJson({
    idInstance,
    apiTokenInstance,
    methodName: 'getStateInstance',
    method: 'GET',
    signal,
  })

  return parseInstanceStateResponse(payload)
}

async function checkAccount(
  idInstance: string,
  apiTokenInstance: string,
  phoneNumber: string,
  signal?: AbortSignal,
): Promise<CheckAccountResponse> {
  // Basic format check only. Phase 5.2 will handle user formatting and country codes.
  if (!isCanonicalPhoneNumber(phoneNumber)) {
    throw { kind: 'invalidInput' } satisfies ApiError
  }

  const payload = await requestJson({
    idInstance,
    apiTokenInstance,
    methodName: 'checkAccount',
    method: 'POST',
    signal,
    jsonBody: { phoneNumber: Number(phoneNumber) },
  })

  return parseCheckAccountResponse(payload)
}

async function sendMessage(
  idInstance: string,
  apiTokenInstance: string,
  input: SendMessageRequest,
  signal?: AbortSignal,
): Promise<SendMessageResponse> {
  if (!isValidSendMessageInput(input)) {
    throw { kind: 'invalidInput' } satisfies ApiError
  }

  const payload = await requestJson({
    idInstance,
    apiTokenInstance,
    methodName: 'sendMessage',
    method: 'POST',
    signal,
    jsonBody: { chatId: input.chatId, message: input.message },
  })

  return parseSendMessageResponse(payload)
}

type JsonRequest =
  | {
      idInstance: string
      apiTokenInstance: string
      methodName: 'getStateInstance'
      method: 'GET'
      signal?: AbortSignal
    }
  | {
      idInstance: string
      apiTokenInstance: string
      methodName: 'checkAccount'
      method: 'POST'
      signal?: AbortSignal
      jsonBody: { phoneNumber: number }
    }
  | {
      idInstance: string
      apiTokenInstance: string
      methodName: 'sendMessage'
      method: 'POST'
      signal?: AbortSignal
      jsonBody: { chatId: string; message: string }
    }

async function requestJson(request: JsonRequest): Promise<unknown> {
  const { idInstance, apiTokenInstance, methodName, method, signal } = request

  if (!isValidInstanceId(idInstance) || !isValidApiToken(apiTokenInstance)) {
    throw { kind: 'invalidInput' } satisfies ApiError
  }

  let encodedToken: string

  try {
    encodedToken = encodeURIComponent(apiTokenInstance)
  } catch {
    // encodeURIComponent throws URIError for malformed UTF-16, such as unpaired surrogates.
    throw { kind: 'invalidInput' } satisfies ApiError
  }

  // GREEN-API keeps the waInstance prefix for Telegram as well as WhatsApp.
  const url = `${GREEN_API_ORIGIN}/waInstance${idInstance}/${methodName}/${encodedToken}`

  const init: RequestInit = {
    method,
    signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  }

  // GET must stay header-free. JSON Content-Type is only for POST methods.
  if (method === 'POST') {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(request.jsonBody)
  }

  let response: Response

  try {
    response = await fetch(url, init)
  } catch (error) {
    throw toApiError(error, signal)
  }

  if (!response.ok) {
    throw { kind: 'http', status: response.status } satisfies ApiError
  }

  let rawBody: string

  try {
    rawBody = await response.text()
  } catch (error) {
    throw toApiError(error, signal)
  }

  return parseJsonPayload(rawBody)
}

function parseJsonPayload(rawBody: string): unknown {
  try {
    return JSON.parse(rawBody) as unknown
  } catch {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }
}

function parseInstanceStateResponse(payload: unknown): InstanceStateResponse {
  if (!isRecord(payload) || !isInstanceState(payload.stateInstance)) {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  return { stateInstance: payload.stateInstance }
}

function parseCheckAccountResponse(payload: unknown): CheckAccountResponse {
  if (!isRecord(payload) || typeof payload.exist !== 'boolean') {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  if (!payload.exist) {
    // Official negative payloads may omit chatId or send null/"". Any other identifier is contradictory.
    if (!isAbsentOrEmptyChatId(payload.chatId)) {
      throw { kind: 'invalidResponse' } satisfies ApiError
    }

    return { exist: false }
  }

  if (!isValidChatId(payload.chatId)) {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  const username = readUsefulUsername(payload.username)

  if (username) {
    return { exist: true, chatId: payload.chatId, username }
  }

  return { exist: true, chatId: payload.chatId }
}

function parseSendMessageResponse(payload: unknown): SendMessageResponse {
  if (!isRecord(payload) || typeof payload.idMessage !== 'string') {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  // Keep the provider identifier as a non-blank string. Do not coerce numbers.
  if (payload.idMessage === '' || payload.idMessage !== payload.idMessage.trim()) {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  return { idMessage: payload.idMessage }
}

function isValidSendMessageInput(input: SendMessageRequest): boolean {
  return (
    isValidChatId(input.chatId) &&
    typeof input.message === 'string' &&
    !isBlankMessage(input.message) &&
    countMessageCharacters(input.message) <= MAX_MESSAGE_CHARACTERS
  )
}

function isValidChatId(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value === value.trim()
}

function isAbsentOrEmptyChatId(value: unknown): boolean {
  return value === undefined || value === null || value === ''
}

function readUsefulUsername(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined
  }

  return value
}

function isCanonicalPhoneNumber(phoneNumber: string): boolean {
  return /^[1-9]\d{0,14}$/.test(phoneNumber)
}

function isValidInstanceId(idInstance: string): boolean {
  return /^\d+$/.test(idInstance)
}

function isValidApiToken(apiTokenInstance: string): boolean {
  // "." and ".." are path navigation segments and must not be sent as a token.
  return apiTokenInstance !== '' && apiTokenInstance !== '.' && apiTokenInstance !== '..'
}

function isInstanceState(value: unknown): value is InstanceState {
  return (
    value === 'authorized' ||
    value === 'notAuthorized' ||
    value === 'blocked' ||
    value === 'suspended' ||
    value === 'starting' ||
    value === 'pendingPassword'
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

function toApiError(error: unknown, signal?: AbortSignal): ApiError {
  if (signal?.aborted || isAbortError(error)) {
    return { kind: 'aborted' }
  }

  // Fetch rejections can include the token-bearing URL in the message or cause.
  if (error instanceof TypeError) {
    return { kind: 'network' }
  }

  return { kind: 'unknown' }
}
