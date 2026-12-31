import type { ApiError } from '@/shared/api/types'

export type LookupErrorCode =
  | 'invalidInput'
  | 'accessDenied'
  | 'rateLimited'
  | 'serviceUnavailable'
  | 'network'
  | 'invalidResponse'
  | 'clientUnavailable'
  | 'unknown'

const LOOKUP_ERROR_MESSAGES: Record<LookupErrorCode, string> = {
  invalidInput: 'Проверьте номер телефона.',
  accessDenied: 'Доступ к API отклонён.',
  rateLimited: 'Слишком много запросов. Повторите попытку позже.',
  serviceUnavailable: 'Сервис GREEN-API временно недоступен.',
  network: 'Не удалось выполнить сетевой запрос. Повторите попытку.',
  invalidResponse: 'Получен некорректный ответ сервера.',
  clientUnavailable: 'Сессия недоступна. Подключитесь снова.',
  unknown: 'Не удалось проверить номер. Повторите попытку.',
}

export const ACCOUNT_NOT_FOUND_MESSAGE =
  'Не удалось найти пользователя. Проверьте номер. Возможно, поиск ограничен настройками приватности.'

export function mapApiErrorToLookupError(error: unknown): LookupErrorCode | null {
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
      return mapHttpStatusToLookupError(apiError.status)
    case 'unknown':
      return 'unknown'
    default:
      return 'unknown'
  }
}

export function mapLookupErrorMessage(code: LookupErrorCode): string {
  return LOOKUP_ERROR_MESSAGES[code]
}

function mapHttpStatusToLookupError(status: number): LookupErrorCode {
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
