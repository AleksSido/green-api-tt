import type { Middleware, UnknownAction } from '@reduxjs/toolkit'
import { connect, disconnect } from '@/app/store/connectionThunks'
import { createAppStore, type AppStore } from '@/app/store/store'
import { createClientManager } from '@/shared/api/clientManager'
import type { Credentials } from '@/shared/api/types'
import { installMockFetch, jsonResponse, readMethodName, unexpectedFetch } from './fetchGuard'
import { FAKE_CREDENTIALS } from './fixtures'

export type CapturedAction = UnknownAction & {
  payload?: unknown
  meta?: unknown
  error?: unknown
}

export function createTestStore() {
  const clientManager = createClientManager()
  const captured: CapturedAction[] = []
  const store = createAppStore(
    { clientManager },
    { extraMiddleware: [createActionCaptureMiddleware(captured)] },
  )

  return { store, clientManager, captured }
}

export function cleanupTestStore(store: AppStore): void {
  store.dispatch(disconnect())
}

export async function connectSession(
  store: AppStore,
  credentials: Credentials = FAKE_CREDENTIALS,
): Promise<void> {
  installMockFetch((call) => {
    if (readMethodName(call.url) === 'getStateInstance') {
      return jsonResponse({ stateInstance: 'authorized' })
    }

    unexpectedFetch(call)
  })

  await store.dispatch(connect(credentials))
}

function createActionCaptureMiddleware(captured: CapturedAction[]): Middleware {
  return () => (next) => (action) => {
    if (isCapturedAction(action)) {
      captured.push(action)
    }

    return next(action)
  }
}

function isCapturedAction(action: unknown): action is CapturedAction {
  return (
    typeof action === 'object' &&
    action !== null &&
    'type' in action &&
    typeof action.type === 'string'
  )
}
