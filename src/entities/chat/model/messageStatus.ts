import type { ChatMessage, OutgoingMessageError } from './types'

const SEND_ERROR_MESSAGES: Record<OutgoingMessageError, string> = {
  invalidInput: 'Не удалось отправить сообщение. Проверьте текст.',
  accessDenied: 'Доступ к API отклонён.',
  rateLimited: 'Слишком много запросов. Повторите попытку позже.',
  serviceUnavailable: 'Сервис GREEN-API временно недоступен.',
  network: 'Не удалось выполнить сетевой запрос.',
  timeout: 'Время ожидания ответа истекло. Повторите попытку.',
  invalidResponse: 'Получен некорректный ответ сервера.',
  clientUnavailable: 'Сессия недоступна. Подключитесь снова.',
  unknown: 'Не удалось отправить сообщение. Повторите попытку.',
}

export const UNCERTAIN_SEND_MESSAGE = 'Не удалось подтвердить отправку'
export const UNCERTAIN_SEND_WARNING = 'Повторная отправка может создать дубликат сообщения.'

export function getOutgoingStatusText(message: ChatMessage): string | undefined {
  if (message.direction !== 'outgoing' || !message.status || message.status === 'accepted') {
    return undefined
  }

  if (message.status === 'pending') {
    return 'Отправка...'
  }

  if (message.status === 'uncertain') {
    return `${UNCERTAIN_SEND_MESSAGE}. ${UNCERTAIN_SEND_WARNING}`
  }

  return message.error ? SEND_ERROR_MESSAGES[message.error] : 'Не удалось отправить сообщение.'
}
