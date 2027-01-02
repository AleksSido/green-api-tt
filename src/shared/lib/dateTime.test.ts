import { describe, expect, it } from 'vitest'
import { formatLocalDaySeparator, formatLocalPreviewTime, formatLocalTime } from './dateTime'

function localTimestamp(
  year: number,
  monthIndex: number,
  day: number,
  hour = 0,
  minute = 0,
): number {
  return new Date(year, monthIndex, day, hour, minute).getTime()
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

describe('dateTime', () => {
  it('formats zero-padded morning time and 24-hour afternoon time', () => {
    const morning = localTimestamp(2026, 2, 5, 9, 5)
    const afternoon = localTimestamp(2026, 2, 5, 15, 7)
    const now = localTimestamp(2026, 2, 5, 18, 0)

    expect(formatLocalTime(morning)).toBe('09:05')
    expect(formatLocalTime(afternoon)).toBe('15:07')
    expect(formatLocalPreviewTime(morning, now)).toBe(formatLocalTime(morning))
    expect(formatLocalPreviewTime(afternoon, now)).toBe(formatLocalTime(afternoon))
    expect(formatLocalDaySeparator(morning, now)).toBe('Сегодня')
  })

  it.each([
    {
      name: 'midnight',
      event: localTimestamp(2026, 2, 5, 23, 59),
      now: localTimestamp(2026, 2, 6, 0, 1),
    },
    {
      name: 'leap-day month boundary',
      event: localTimestamp(2024, 1, 29, 23, 59),
      now: localTimestamp(2024, 2, 1, 0, 1),
    },
    {
      name: 'year boundary',
      event: localTimestamp(2025, 11, 31, 23, 59),
      now: localTimestamp(2026, 0, 1, 0, 1),
    },
  ])('labels yesterday across $name as Вчера', ({ event, now }) => {
    expect(formatLocalPreviewTime(event, now)).toBe('Вчера')
    expect(formatLocalDaySeparator(event, now)).toBe('Вчера')
  })

  it('treats a two-calendar-days-old event as a date even when under 48 hours', () => {
    const event = localTimestamp(2026, 2, 1, 23, 0)
    const now = localTimestamp(2026, 2, 3, 0, 30)

    expect(now - event).toBeLessThan(48 * 60 * 60 * 1000)
    expect(formatLocalPreviewTime(event, now)).toBe('01.03')
    expect(formatLocalDaySeparator(event, now)).toBe('1 марта')
  })

  it('formats older same-year and different-year dates in both helpers', () => {
    const sameYearEvent = localTimestamp(2026, 2, 5, 12, 0)
    const sameYearNow = localTimestamp(2026, 5, 20, 12, 0)
    const otherYearEvent = localTimestamp(2024, 2, 5, 12, 0)
    const otherYearNow = localTimestamp(2026, 5, 20, 12, 0)

    expect(formatLocalPreviewTime(sameYearEvent, sameYearNow)).toBe('05.03')
    expect(formatLocalDaySeparator(sameYearEvent, sameYearNow)).toBe('5 марта')
    expect(formatLocalPreviewTime(otherYearEvent, otherYearNow)).toBe('05.03.2024')

    const longDate = normalizeWhitespace(formatLocalDaySeparator(otherYearEvent, otherYearNow))
    expect(longDate).toContain('2024')
    expect(longDate).toMatch(/^5 марта 2024/)
  })
})
