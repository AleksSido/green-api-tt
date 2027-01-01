import { isAbortError, normalizeApiError } from '@/shared/api/apiError'

export type LookupErrorCode =
  | 'invalidInput'
  | 'accessDenied'
  | 'rateLimited'
  | 'serviceUnavailable'
  | 'network'
  | 'timeout'
  | 'invalidResponse'
  | 'clientUnavailable'
  | 'identityConflict'
  | 'unknown'

const LOOKUP_ERROR_MESSAGES: Record<LookupErrorCode, string> = {
  invalidInput: 'Проверьте номер телефона.',
  accessDenied: 'Доступ к API отклонён.',
  rateLimited: 'Слишком много запросов. Повторите попытку позже.',
  serviceUnavailable: 'Сервис GREEN-API временно недоступен.',
  network: 'Не удалось выполнить сетевой запрос. Повторите попытку.',
  timeout: 'Время ожидания ответа истекло. Повторите попытку.',
  invalidResponse: 'Получен некорректный ответ сервера.',
  clientUnavailable: 'Сессия недоступна. Подключитесь снова.',
  identityConflict:
    'Не удалось однозначно определить получателя. Проверьте номер телефона и повторите попытку.',
  unknown: 'Не удалось проверить номер. Повторите попытку.',
}

export const ACCOUNT_NOT_FOUND_MESSAGE =
  'Не удалось найти пользователя. Проверьте номер. Возможно, поиск ограничен настройками приватности.'

export function mapApiErrorToLookupError(error: unknown): LookupErrorCode | null {
  if (error == null) {
    return null
  }

  const apiError = normalizeApiError(error)

  if (apiError.kind === 'aborted' || (isAbortError(error) && apiError.kind !== 'timeout')) {
    return null
  }

  switch (apiError.kind) {
    case 'invalidInput':
      return 'invalidInput'
    case 'network':
      return 'network'
    case 'timeout':
      return 'timeout'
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
