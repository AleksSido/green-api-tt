export function formatLocalDaySeparator(timestamp: number, now = Date.now()): string {
  const event = new Date(timestamp)
  const reference = new Date(now)

  if (isSameDay(event, reference)) {
    return 'Сегодня'
  }

  if (isYesterday(event, reference)) {
    return 'Вчера'
  }

  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'long',
  }

  if (event.getFullYear() !== reference.getFullYear()) {
    options.year = 'numeric'
  }

  return event.toLocaleDateString('ru-RU', options)
}

export function formatLocalPreviewTime(timestamp: number, now = Date.now()): string {
  const event = new Date(timestamp)
  const reference = new Date(now)

  if (isSameDay(event, reference)) {
    return event.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
  }

  const options: Intl.DateTimeFormatOptions = {
    day: '2-digit',
    month: '2-digit',
  }

  if (event.getFullYear() !== reference.getFullYear()) {
    options.year = 'numeric'
  }

  return event.toLocaleDateString('ru-RU', options)
}

function isSameDay(left: Date, right: Date): boolean {
  return (
    left.getDate() === right.getDate() &&
    left.getMonth() === right.getMonth() &&
    left.getFullYear() === right.getFullYear()
  )
}

function isYesterday(date: Date, reference: Date): boolean {
  const yesterday = new Date(reference)
  yesterday.setDate(reference.getDate() - 1)
  return isSameDay(date, yesterday)
}
