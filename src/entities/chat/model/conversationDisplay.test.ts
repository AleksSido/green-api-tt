import { describe, expect, it } from 'vitest'
import type { Conversation } from './types'
import { getConversationAvatarLabel, getConversationTitle } from './conversationDisplay'

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    id: 'local-1',
    chatId: '10000000',
    messages: [],
    draft: '',
    ...overrides,
  }
}

describe('conversationDisplay', () => {
  it('uses uppercase first and last word initials for multiword names', () => {
    expect(getConversationAvatarLabel(conversation({ username: 'Александр Сидоров' }), 1)).toBe(
      'АС',
    )
    expect(getConversationAvatarLabel(conversation({ username: 'John Michael Smith' }), 1)).toBe(
      'JS',
    )
  })

  it('normalizes extra whitespace before taking initials', () => {
    expect(
      getConversationAvatarLabel(conversation({ username: '  Александр   Сидоров  ' }), 1),
    ).toBe('АС')
    expect(getConversationTitle(conversation({ username: '  Александр   Сидоров  ' }), 1)).toBe(
      'Александр   Сидоров',
    )
  })

  it('strips a leading @ for initials and keeps the handle intact in titles', () => {
    const handle = conversation({ username: '@alexander' })

    expect(getConversationTitle(handle, 1)).toBe('@alexander')
    expect(getConversationAvatarLabel(handle, 1)).toBe('AL')
  })

  it('takes up to two Unicode code points from a single-word name', () => {
    expect(getConversationAvatarLabel(conversation({ username: 'Александр' }), 1)).toBe('АЛ')
    expect(getConversationAvatarLabel(conversation({ username: 'Я' }), 1)).toBe('Я')
  })

  it('does not split an astral character when taking single-word initials', () => {
    expect(getConversationAvatarLabel(conversation({ username: '😀яна' }), 1)).toBe('😀Я')
    expect(getConversationAvatarLabel(conversation({ username: '😀' }), 1)).toBe('😀')
  })

  it('falls back to the last two phone digits when there is no usable name', () => {
    const phoneOnly = conversation({ phoneNumber: '79991234567' })

    expect(getConversationTitle(phoneOnly, 4)).toBe('+79991234567')
    expect(getConversationAvatarLabel(phoneOnly, 4)).toBe('67')
  })

  it('prefers a usable username over a phone number', () => {
    const named = conversation({ username: 'Анна Тестовая', phoneNumber: '79991234567' })

    expect(getConversationTitle(named, 2)).toBe('Анна Тестовая')
    expect(getConversationAvatarLabel(named, 2)).toBe('АТ')
  })

  it('falls back to the creation number when identity is missing', () => {
    const anonymous = conversation()

    expect(getConversationTitle(anonymous, 2)).toBe('Контакт №2')
    expect(getConversationAvatarLabel(anonymous, 2)).toBe('К2')
    expect(getConversationTitle(anonymous, 12)).toBe('Контакт №12')
    expect(getConversationAvatarLabel(anonymous, 12)).toBe('К12')
  })

  it('falls back after a username that has no usable initials', () => {
    expect(getConversationAvatarLabel(conversation({ username: '@' }), 3)).toBe('К3')
    expect(
      getConversationAvatarLabel(conversation({ username: '@', phoneNumber: '79991234567' }), 3),
    ).toBe('67')
  })
})
