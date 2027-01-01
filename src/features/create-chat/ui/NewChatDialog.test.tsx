// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStore } from '@/app/store/store'
import {
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import { CHAT_A, PHONE_A } from '@/test/fixtures'
import { renderApp } from '@/test/renderApp'
import { setupDomSuite } from '@/test/setupDom'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'

setupDomSuite()

let activeStore: AppStore | undefined

async function flushUi(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await vi.advanceTimersByTimeAsync(0)
}

describe('NewChatDialog', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('releases a timed-out lookup and allows another attempt', async () => {
    vi.useFakeTimers()
    const { store } = createTestStore()
    activeStore = store
    await connectSession(store)

    let lookupCalls = 0
    installMockFetch((call) => {
      const methodName = readMethodName(call.url)
      if (methodName === 'receiveNotification') {
        return pendingUntilAbort(call.signal)
      }
      if (methodName === 'checkAccount') {
        lookupCalls += 1
        if (lookupCalls === 1) {
          return pendingUntilAbort(call.signal)
        }
        return jsonResponse({ exist: true, chatId: CHAT_A, username: 'Анна' })
      }
      unexpectedFetch(call)
    })

    renderApp({ store, initialEntries: ['/chat'] })
    await flushUi()
    expect(screen.getByRole('heading', { name: 'Чаты' })).toBeInTheDocument()

    fireEvent.click(screen.getAllByRole('button', { name: 'Новый чат' })[0]!)
    await flushUi()
    fireEvent.change(screen.getByLabelText('Номер телефона'), {
      target: { value: `+${PHONE_A}` },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await flushUi()
    expect(lookupCalls).toBe(1)
    expect(screen.getByRole('button', { name: 'Проверка...' })).toBeInTheDocument()

    await vi.advanceTimersByTimeAsync(14_999)
    expect(screen.getByRole('button', { name: 'Проверка...' })).toBeInTheDocument()

    await vi.advanceTimersByTimeAsync(1)
    await flushUi()
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Время ожидания ответа истекло. Повторите попытку.',
    )
    expect(screen.getByRole('button', { name: 'Создать чат' })).toBeEnabled()

    fireEvent.click(screen.getByRole('button', { name: 'Создать чат' }))
    await flushUi()
    expect(store.getState().chat.conversations).toHaveLength(1)
    expect(lookupCalls).toBe(2)
  })
})
