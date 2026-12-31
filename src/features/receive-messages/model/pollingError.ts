import type { ApiError } from '@/shared/api/types'

export type PollingFailureKind = 'aborted' | 'auth' | 'configuration' | 'transient' | 'unavailable'

export type PollingUiStatus =
  | { kind: 'ok' }
  | { kind: 'retrying'; message: string }
  | { kind: 'paused'; message: string; canRetry: boolean }

export const POLLING_RETRYING_MESSAGE =
  'Не удалось получить входящие сообщения. Повторная попытка...'
export const POLLING_PAUSED_MESSAGE =
  'Не удалось обработать входящее уведомление. Получение сообщений приостановлено.'
export const POLLING_AUTH_MESSAGE = 'Доступ к API отклонён. Подключитесь снова.'
export const POLLING_CONFIGURATION_MESSAGE =
  'Не удалось получать уведомления. Проверьте настройки инстанса GREEN-API.'
export const POLLING_UNAVAILABLE_MESSAGE = 'Сессия недоступна. Подключитесь снова.'

export function classifyPollingFailure(error: unknown): PollingFailureKind {
  const apiError = readApiError(error)

  if (!apiError || apiError.kind === 'unknown') {
    return 'transient'
  }

  switch (apiError.kind) {
    case 'aborted':
      return 'aborted'
    case 'clientUnavailable':
      return 'unavailable'
    case 'invalidInput':
      return 'configuration'
    case 'network':
    case 'invalidResponse':
      return 'transient'
    case 'http':
      return classifyHttpFailure(apiError.status)
    default:
      return 'transient'
  }
}

export function mapPollingFailureMessage(kind: PollingFailureKind): string {
  switch (kind) {
    case 'auth':
      return POLLING_AUTH_MESSAGE
    case 'configuration':
      return POLLING_CONFIGURATION_MESSAGE
    case 'unavailable':
      return POLLING_UNAVAILABLE_MESSAGE
    case 'aborted':
    case 'transient':
      return POLLING_RETRYING_MESSAGE
    default:
      return POLLING_RETRYING_MESSAGE
  }
}

function classifyHttpFailure(status: number): PollingFailureKind {
  if (status === 401 || status === 403) {
    return 'auth'
  }

  if (status === 400 || status === 404) {
    return 'configuration'
  }

  return 'transient'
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
