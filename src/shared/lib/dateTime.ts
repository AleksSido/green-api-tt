const LOCALE = 'ru-RU'

const timeFormatter = new Intl.DateTimeFormat(LOCALE, {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const previewDateFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: '2-digit',
})

const previewDateWithYearFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const daySeparatorFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'long',
})

const daySeparatorWithYearFormatter = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

export function formatLocalTime(timestamp: number): string {
  return timeFormatter.format(timestamp)
}

export function formatLocalDaySeparator(timestamp: number, now = Date.now()): string {
  const event = new Date(timestamp)
  const reference = new Date(now)

  if (isSameDay(event, reference)) {
    return 'Сегодня'
  }

  if (isYesterday(event, reference)) {
    return 'Вчера'
  }

  if (event.getFullYear() !== reference.getFullYear()) {
    return daySeparatorWithYearFormatter.format(event)
  }

  return daySeparatorFormatter.format(event)
}

export function formatLocalPreviewTime(timestamp: number, now = Date.now()): string {
  const event = new Date(timestamp)
  const reference = new Date(now)

  if (isSameDay(event, reference)) {
    return timeFormatter.format(event)
  }

  if (isYesterday(event, reference)) {
    return 'Вчера'
  }

  if (event.getFullYear() !== reference.getFullYear()) {
    return previewDateWithYearFormatter.format(event)
  }

  return previewDateFormatter.format(event)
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
