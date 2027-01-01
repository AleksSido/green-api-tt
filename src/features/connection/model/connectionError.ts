import type { ApiError, InstanceState } from '@/shared/api/types'

export type ConnectionErrorCode =
  | Exclude<InstanceState, 'authorized'>
  | 'invalidInput'
  | 'accessDenied'
  | 'rateLimited'
  | 'serviceUnavailable'
  | 'network'
  | 'timeout'
  | 'invalidResponse'
  | 'clientUnavailable'
  | 'unknown'

const CONNECTION_ERROR_MESSAGES: Record<ConnectionErrorCode, string> = {
  notAuthorized: 'Инстанс не авторизован. Авторизуйте его в GREEN-API и повторите попытку.',
  pendingPassword: 'Завершите авторизацию инстанса в GREEN-API, затем повторите попытку.',
  blocked: 'Инстанс заблокирован.',
  suspended: 'Инстанс приостановлен.',
  starting: 'Инстанс ещё запускается. Повторите попытку позже.',
  invalidInput: 'Проверьте ID инстанса и API-токен.',
  accessDenied: 'Доступ к API отклонён.',
  rateLimited: 'Слишком много запросов. Повторите попытку позже.',
  serviceUnavailable: 'Сервис GREEN-API временно недоступен.',
  network: 'Не удалось выполнить сетевой запрос.',
  timeout: 'Время ожидания ответа истекло. Повторите попытку.',
  invalidResponse: 'Получен некорректный ответ сервера.',
  clientUnavailable: 'Не удалось подключиться. Повторите попытку.',
  unknown: 'Не удалось подключиться. Повторите попытку.',
}

export function mapProviderStateToConnectionError(
  stateInstance: Exclude<InstanceState, 'authorized'>,
): ConnectionErrorCode {
  return stateInstance
}

export function mapApiErrorToConnectionError(error: ApiError): ConnectionErrorCode {
  switch (error.kind) {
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
      return mapHttpStatusToConnectionError(error.status)
    case 'aborted':
    case 'unknown':
      return 'unknown'
    default:
      return 'unknown'
  }
}

export function mapConnectionErrorMessage(code: ConnectionErrorCode): string {
  return CONNECTION_ERROR_MESSAGES[code]
}

function mapHttpStatusToConnectionError(status: number): ConnectionErrorCode {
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
