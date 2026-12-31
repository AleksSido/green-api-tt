import type { ApiError, Credentials, InstanceState, InstanceStateResponse } from './types'

const GREEN_API_ORIGIN = 'https://api.green-api.com'

export type GreenApiClient = {
  getStateInstance: (signal?: AbortSignal) => Promise<InstanceStateResponse>
}

export function createGreenApiClient(credentials: Credentials): GreenApiClient {
  const idInstance = credentials.idInstance.trim()
  const apiTokenInstance = credentials.apiTokenInstance.trim()

  return {
    getStateInstance(signal?: AbortSignal) {
      return getStateInstance(idInstance, apiTokenInstance, signal)
    },
  }
}

async function getStateInstance(
  idInstance: string,
  apiTokenInstance: string,
  signal?: AbortSignal,
): Promise<InstanceStateResponse> {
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
  const url = `${GREEN_API_ORIGIN}/waInstance${idInstance}/getStateInstance/${encodedToken}`

  let response: Response

  try {
    response = await fetch(url, {
      method: 'GET',
      signal,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    })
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

  return parseInstanceStateResponse(rawBody)
}

function parseInstanceStateResponse(rawBody: string): InstanceStateResponse {
  let payload: unknown

  try {
    payload = JSON.parse(rawBody) as unknown
  } catch {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  if (!isRecord(payload) || !isInstanceState(payload.stateInstance)) {
    throw { kind: 'invalidResponse' } satisfies ApiError
  }

  return { stateInstance: payload.stateInstance }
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
