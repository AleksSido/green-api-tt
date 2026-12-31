import { useEffect, useState } from 'react'
import { useStore } from 'react-redux'
import { useAppDispatch, useAppSelector } from '@/app/store/hooks'
import type { AppStore } from '@/app/store/store'
import { selectIsConnected, selectSessionAttemptId } from '@/features/connection/model/sessionSlice'
import { runNotificationPollingLoop } from './notificationPolling'
import type { PollingUiStatus } from './pollingError'

export function useNotificationPolling() {
  const dispatch = useAppDispatch()
  const store = useStore() as AppStore
  const isConnected = useAppSelector(selectIsConnected)
  const attemptId = useAppSelector(selectSessionAttemptId)
  const [status, setStatus] = useState<PollingUiStatus>({ kind: 'ok' })
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    if (!isConnected || !attemptId) {
      return
    }

    const controller = new AbortController()
    let cancelled = false

    const start = () => {
      if (cancelled) {
        return
      }

      void runNotificationPollingLoop({
        dispatch,
        getState: store.getState,
        attemptId,
        signal: controller.signal,
        onStatus: (nextStatus) => {
          if (!cancelled) {
            setStatus(nextStatus)
          }
        },
      })
    }

    // Defer the first receive until StrictMode cleanup can cancel a discarded mount.
    const timeoutId = window.setTimeout(start, 0)

    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [attemptId, dispatch, isConnected, retryNonce, store])

  function retryPolling() {
    setStatus({ kind: 'ok' })
    setRetryNonce((value) => value + 1)
  }

  return {
    status: isConnected && attemptId ? status : { kind: 'ok' as const },
    retryPolling,
  }
}
