import { afterEach, beforeEach, vi } from 'vitest'
import { assertNoUnexpectedFetch, installBlockingFetch, restoreFetch } from './fetchGuard'

beforeEach(() => {
  installBlockingFetch()
})

afterEach(() => {
  try {
    assertNoUnexpectedFetch()
  } finally {
    restoreFetch()
    vi.useRealTimers()
  }
})
