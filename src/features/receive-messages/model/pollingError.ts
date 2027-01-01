import { isAbortError, normalizeApiError } from '@/shared/api/apiError'

export type PollingFailureKind = 'aborted' | 'auth' | 'configuration' | 'transient' | 'unavailable'

export type PollingUiStatus =
  | { kind: 'ok' }
  | { kind: 'retrying'; message: string }
  | { kind: 'paused'; message: string; canRetry: boolean }
  | { kind: 'recoverable'; message: string; canSkip: boolean }
  | { kind: 'recovering'; message: string }

export const POLLING_RETRYING_MESSAGE =
  'Не удалось получить входящие сообщения. Повторная попытка...'
export const POLLING_PAUSED_MESSAGE = 'Получение сообщений приостановлено.'
export const POLLING_MALFORMED_MESSAGE =
  'Не удалось обработать уведомление. Получение сообщений приостановлено.'
export const POLLING_MALFORMED_REPEATED_MESSAGE =
  'Это уведомление снова не удалось обработать. Оно блокирует получение следующих сообщений.'
export const POLLING_RECOVERING_MESSAGE = 'Удаление уведомления...'
export const POLLING_AUTH_MESSAGE = 'Доступ к API отклонён. Подключитесь снова.'
export const POLLING_CONFIGURATION_MESSAGE =
  'Не удалось получать уведомления. Проверьте настройки инстанса GREEN-API.'
export const POLLING_UNAVAILABLE_MESSAGE = 'Сессия недоступна. Подключитесь снова.'

export function classifyPollingFailure(error: unknown): PollingFailureKind {
  if (error == null) {
    return 'transient'
  }

  const apiError = normalizeApiError(error)

  if (apiError.kind === 'timeout') {
    return 'transient'
  }

  if (apiError.kind === 'aborted' || isAbortError(error)) {
    return 'aborted'
  }

  if (apiError.kind === 'unknown') {
    return 'transient'
  }

  switch (apiError.kind) {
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

export function mapPausedFailureMessage(kind: PollingFailureKind): string {
  if (kind === 'auth' || kind === 'configuration' || kind === 'unavailable') {
    return mapPollingFailureMessage(kind)
  }

  return POLLING_PAUSED_MESSAGE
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
