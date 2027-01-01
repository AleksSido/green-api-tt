import {
  countMessageCharacters,
  isBlankMessage,
  MAX_MESSAGE_CHARACTERS,
} from '@/shared/lib/messageText'
import { isAbortError } from './apiError'
import { normalizeIncomingNotification } from './notification'
import type {
  ApiError,
  CheckAccountResponse,
  Credentials,
  DeleteNotificationResponse,
  InstanceState,
  InstanceStateResponse,
  ReceiveNotificationResponse,
  SendMessageRequest,
  SendMessageResponse,
} from './types'

const GREEN_API_ORIGIN = 'https://api.green-api.com'
const RECEIVE_TIMEOUT_SECONDS = 20

const REQUEST_TIMEOUT_MS = {
  getStateInstance: 15_000,
  checkAccount: 15_000,
  sendMessage: 20_000,
  receiveNotification: 35_000,
  deleteNotification: 15_000,
} as const

export type GreenApiClient = {
  getStateInstance: (signal?: AbortSignal) => Promise<InstanceStateResponse>
  checkAccount: (phoneNumber: string, signal?: AbortSignal) => Promise<CheckAccountResponse>
  sendMessage: (input: SendMessageRequest, signal?: AbortSignal) => Promise<SendMessageResponse>
  receiveNotification: (signal?: AbortSignal) => Promise<ReceiveNotificationResponse>
  deleteNotification: (
    receiptId: number,
    signal?: AbortSignal,
  ) => Promise<DeleteNotificationResponse>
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
    receiveNotification(signal?: AbortSignal) {
      return receiveNotification(idInstance, apiTokenInstance, signal)
    },
    deleteNotification(receiptId: number, signal?: AbortSignal) {
      return deleteNotification(idInstance, apiTokenInstance, receiptId, signal)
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

async function receiveNotification(
  idInstance: string,
  apiTokenInstance: string,
  signal?: AbortSignal,
): Promise<ReceiveNotificationResponse> {
  const rawBody = await requestText({
    idInstance,
    apiTokenInstance,
    methodName: 'receiveNotification',
    method: 'GET',
    signal,
    query: { receiveTimeout: String(RECEIVE_TIMEOUT_SECONDS) },
    allowEmptyBody: true,
  })

  // Empty body and JSON null mean the long poll timed out with an empty queue.
  if (rawBody.trim() === '') {
    return { kind: 'idle' }
  }

  const payload = parseJsonPayload(rawBody)
  if (payload === null) {
    return { kind: 'idle' }
  }

  return parseReceiveNotificationResponse(payload)
}

async function deleteNotification(
  idInstance: string,
  apiTokenInstance: string,
  receiptId: number,
  signal?: AbortSignal,
): Promise<DeleteNotificationResponse> {
  if (!isSafeReceiptId(receiptId)) {
    throw { kind: 'invalidInput' } satisfies ApiError
  }

  const payload = await requestJson({
    idInstance,
    apiTokenInstance,
    methodName: 'deleteNotification',
    method: 'DELETE',
    signal,
    pathSuffix: String(receiptId),
  })

  return parseDeleteNotificationResponse(payload)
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
  | {
      idInstance: string
      apiTokenInstance: string
      methodName: 'receiveNotification'
      method: 'GET'
      signal?: AbortSignal
      query: { receiveTimeout: string }
      allowEmptyBody: true
    }
  | {
      idInstance: string
      apiTokenInstance: string
      methodName: 'deleteNotification'
      method: 'DELETE'
      signal?: AbortSignal
      pathSuffix: string
    }

async function requestJson(request: JsonRequest): Promise<unknown> {
  const rawBody = await requestText(request)
  return parseJsonPayload(rawBody)
}

async function requestText(request: JsonRequest): Promise<string> {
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
  let url = `${GREEN_API_ORIGIN}/waInstance${idInstance}/${methodName}/${encodedToken}`

  if (request.methodName === 'deleteNotification') {
    url = `${url}/${request.pathSuffix}`
  }

  if (request.methodName === 'receiveNotification') {
    url = `${url}?receiveTimeout=${request.query.receiveTimeout}`
  }

  if (signal?.aborted) {
    throw { kind: 'aborted' } satisfies ApiError
  }

  const deadline = startRequestDeadline(REQUEST_TIMEOUT_MS[methodName], signal)

  const init: RequestInit = {
    method,
    signal: deadline.signal,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
  }

  // GET and DELETE must stay header-free. JSON Content-Type is only for POST methods.
  if (method === 'POST') {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(request.jsonBody)
  }

  try {
    let response: Response

    try {
      response = await fetch(url, init)
    } catch (error) {
      throw toTransportApiError(error, deadline)
    }

    if (!response.ok) {
      await discardResponseBody(response, deadline)
      throwIfDeadlineSettled(deadline)
      throw { kind: 'http', status: response.status } satisfies ApiError
    }

    try {
      return await response.text()
    } catch (error) {
      throw toTransportApiError(error, deadline)
    }
  } finally {
    deadline.cleanup()
  }
}

type RequestDeadline = {
  signal: AbortSignal
  timedOut: () => boolean
  callerAborted: () => boolean
  cleanup: () => void
}

function startRequestDeadline(timeoutMs: number, callerSignal?: AbortSignal): RequestDeadline {
  const controller = new AbortController()
  let cause: 'timeout' | 'caller' | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const abortWithCause = (nextCause: 'timeout' | 'caller') => {
    if (cause === null) {
      cause = nextCause
    }

    if (!controller.signal.aborted) {
      controller.abort()
    }
  }

  const onCallerAbort = () => {
    abortWithCause('caller')
  }

  if (callerSignal) {
    callerSignal.addEventListener('abort', onCallerAbort)
    if (callerSignal.aborted) {
      onCallerAbort()
    }
  }

  timer = setTimeout(() => {
    abortWithCause('timeout')
  }, timeoutMs)

  return {
    signal: controller.signal,
    timedOut: () => cause === 'timeout',
    callerAborted: () => cause === 'caller' || Boolean(callerSignal?.aborted),
    cleanup: () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }

      callerSignal?.removeEventListener('abort', onCallerAbort)
    },
  }
}

async function discardResponseBody(response: Response, deadline: RequestDeadline): Promise<void> {
  try {
    if (response.body) {
      await response.body.cancel()
      return
    }

    await response.text()
  } catch (error) {
    if (deadline.timedOut() || deadline.callerAborted() || isAbortError(error)) {
      throw toTransportApiError(error, deadline)
    }
  }
}

function throwIfDeadlineSettled(deadline: RequestDeadline): void {
  if (deadline.timedOut()) {
    throw { kind: 'timeout' } satisfies ApiError
  }

  if (deadline.callerAborted()) {
    throw { kind: 'aborted' } satisfies ApiError
  }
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

function parseReceiveNotificationResponse(payload: unknown): ReceiveNotificationResponse {
  if (!isRecord(payload) || !isSafeReceiptId(payload.receiptId)) {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  // A validated receipt with a missing, null or unprocessable body is recoverable malformed input.
  const body = Object.hasOwn(payload, 'body') ? payload.body : undefined

  return {
    kind: 'notification',
    receiptId: payload.receiptId,
    notification: normalizeIncomingNotification(body),
  }
}

function parseDeleteNotificationResponse(payload: unknown): DeleteNotificationResponse {
  if (!isRecord(payload) || typeof payload.result !== 'boolean') {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  return { result: payload.result }
}

export function isSafeReceiptId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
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

function toTransportApiError(error: unknown, deadline: RequestDeadline): ApiError {
  if (deadline.timedOut()) {
    return { kind: 'timeout' }
  }

  if (deadline.callerAborted() || isAbortError(error)) {
    return { kind: 'aborted' }
  }

  // Fetch rejections can include the token-bearing URL in the message or cause.
  if (error instanceof TypeError) {
    return { kind: 'network' }
  }

  return { kind: 'unknown' }
}
