import type { AppStore } from '@/app/store/store'
import {
  runNotificationPollingLoop,
  type PollingTimings,
} from '@/features/receive-messages/model/notificationPolling'
import type { PollingUiStatus } from '@/features/receive-messages/model/pollingError'
import { SHORT_POLLING_TIMINGS } from './fixtures'

export function startPollingLoop(
  store: AppStore,
  options?: {
    timings?: Partial<PollingTimings>
    confirmedSkipReceiptId?: number
    onStatus?: (status: PollingUiStatus) => void
  },
) {
  const attemptId = store.getState().session.attemptId
  if (!attemptId) {
    throw new Error('Polling loop requires a connected session')
  }

  const controller = new AbortController()
  const statuses: PollingUiStatus[] = []
  const loop = runNotificationPollingLoop({
    dispatch: store.dispatch,
    getState: store.getState,
    attemptId,
    signal: controller.signal,
    timings: { ...SHORT_POLLING_TIMINGS, ...options?.timings },
    confirmedSkipReceiptId: options?.confirmedSkipReceiptId,
    onStatus: (status) => {
      statuses.push(status)
      options?.onStatus?.(status)
    },
  })

  return { controller, loop, statuses }
}

export async function stopPollingLoop(
  controller: AbortController,
  loop: Promise<void>,
): Promise<void> {
  controller.abort()
  await loop
}
