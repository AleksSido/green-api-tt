import { useEffect, useRef, useState } from 'react'
import { useAppDispatch, useAppSelector, useAppStore } from '@/app/store/hooks'
import type { AppStore } from '@/app/store/store'
import { selectIsConnected, selectSessionAttemptId } from '@/features/connection/model/sessionSlice'
import { isSafeReceiptId } from '@/shared/api/greenApiClient'
import { runNotificationPollingLoop, type PollingObservation } from './notificationPolling'
import {
  POLLING_MALFORMED_MESSAGE,
  POLLING_MALFORMED_REPEATED_MESSAGE,
  POLLING_RECOVERING_MESSAGE,
  POLLING_RETRYING_MESSAGE,
  type PollingUiStatus,
} from './pollingError'

const MIN_CONFIRMED_SKIP_OBSERVATIONS = 2

type RecoveryCandidate = {
  attemptId: string
  receiptId: number
  observations: number
}

export type SkipConfirmationTarget = {
  attemptId: string
  receiptId: number
  operationId: number
}

type PendingConfirmedSkip = {
  attemptId: string
  receiptId: number
}

export function useNotificationPolling() {
  const dispatch = useAppDispatch()
  const store = useAppStore()
  const isConnected = useAppSelector(selectIsConnected)
  const attemptId = useAppSelector(selectSessionAttemptId)
  const sessionIdentity = isConnected && attemptId ? attemptId : null
  const [activeSessionId, setActiveSessionId] = useState(sessionIdentity)
  const [status, setStatus] = useState<PollingUiStatus>({ kind: 'ok' })
  const [retryNonce, setRetryNonce] = useState(0)
  const [skipNonce, setSkipNonce] = useState(0)
  const [confirmation, setConfirmation] = useState<SkipConfirmationTarget | null>(null)
  const candidateRef = useRef<RecoveryCandidate | null>(null)
  const activeConfirmationRef = useRef<SkipConfirmationTarget | null>(null)
  const pendingConfirmedSkipRef = useRef<PendingConfirmedSkip | null>(null)
  const operationIdRef = useRef(0)
  const actionLockRef = useRef(false)
  const sessionKeyRef = useRef(sessionIdentity)

  if (activeSessionId !== sessionIdentity) {
    setActiveSessionId(sessionIdentity)
    setStatus({ kind: 'ok' })
    setConfirmation(null)
    setRetryNonce(0)
    setSkipNonce(0)
  }

  useEffect(() => {
    return () => {
      activeConfirmationRef.current = null
      pendingConfirmedSkipRef.current = null
      candidateRef.current = null
    }
  }, [])

  useEffect(() => {
    if (sessionKeyRef.current !== sessionIdentity) {
      candidateRef.current = null
      activeConfirmationRef.current = null
      pendingConfirmedSkipRef.current = null
      actionLockRef.current = false
      sessionKeyRef.current = sessionIdentity
    }

    if (!isConnected || !attemptId) {
      return
    }

    const controller = new AbortController()
    let cancelled = false

    function invalidateActiveConfirmation() {
      activeConfirmationRef.current = null
      setConfirmation(null)
    }

    const start = () => {
      if (cancelled) {
        return
      }

      const session = store.getState().session
      if (session.status !== 'connected' || session.attemptId !== attemptId) {
        return
      }

      const confirmedSkipReceiptId = consumePendingConfirmedSkip(pendingConfirmedSkipRef, attemptId)

      void runNotificationPollingLoop({
        dispatch,
        getState: store.getState,
        attemptId,
        signal: controller.signal,
        confirmedSkipReceiptId,
        onObservation: (observation) => {
          if (!cancelled) {
            applyObservation(observation, attemptId, candidateRef, invalidateActiveConfirmation)
          }
        },
        onStatus: (nextStatus) => {
          if (cancelled) {
            return
          }

          const resolvedStatus = resolvePollingStatus(nextStatus, candidateRef.current)
          if (resolvedStatus.kind === 'paused' || resolvedStatus.kind === 'recoverable') {
            actionLockRef.current = false
          }
          setStatus(resolvedStatus)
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
  }, [attemptId, dispatch, isConnected, retryNonce, sessionIdentity, skipNonce, store])

  function retryPolling() {
    if (actionLockRef.current || (status.kind !== 'paused' && status.kind !== 'recoverable')) {
      return
    }

    if (status.kind === 'paused' && !status.canRetry) {
      return
    }

    actionLockRef.current = true
    pendingConfirmedSkipRef.current = null
    invalidateConfirmationAuthorization()
    setStatus({ kind: 'retrying', message: POLLING_RETRYING_MESSAGE })
    setRetryNonce((value) => value + 1)
  }

  function openSkipConfirmation() {
    const connectedAttemptId = readConnectedAttemptId(store)
    const candidate = candidateRef.current
    if (
      actionLockRef.current ||
      !connectedAttemptId ||
      status.kind !== 'recoverable' ||
      !status.canSkip ||
      !isEligibleRecoveryCandidate(candidate, connectedAttemptId)
    ) {
      return
    }

    operationIdRef.current += 1
    const nextConfirmation: SkipConfirmationTarget = {
      attemptId: connectedAttemptId,
      receiptId: candidate.receiptId,
      operationId: operationIdRef.current,
    }
    activeConfirmationRef.current = nextConfirmation
    setConfirmation(nextConfirmation)
  }

  function cancelSkipConfirmation() {
    invalidateConfirmationAuthorization()
  }

  function confirmSkipNotification(captured: SkipConfirmationTarget) {
    if (!matchesActiveConfirmation(activeConfirmationRef.current, captured)) {
      return
    }

    const connectedAttemptId = readConnectedAttemptId(store)
    const candidate = candidateRef.current
    if (
      actionLockRef.current ||
      !connectedAttemptId ||
      captured.attemptId !== connectedAttemptId ||
      !isEligibleRecoveryCandidate(candidate, captured.attemptId) ||
      candidate.receiptId !== captured.receiptId ||
      !isSafeReceiptId(captured.receiptId)
    ) {
      invalidateConfirmationAuthorization()
      return
    }

    actionLockRef.current = true
    invalidateConfirmationAuthorization()
    pendingConfirmedSkipRef.current = {
      attemptId: captured.attemptId,
      receiptId: captured.receiptId,
    }
    setStatus({ kind: 'recovering', message: POLLING_RECOVERING_MESSAGE })
    setSkipNonce((value) => value + 1)
  }

  function invalidateConfirmationAuthorization() {
    activeConfirmationRef.current = null
    setConfirmation(null)
  }

  const visibleStatus = sessionIdentity ? status : { kind: 'ok' as const }
  const visibleConfirmation =
    sessionIdentity && confirmation?.attemptId === sessionIdentity ? confirmation : null

  return {
    status: visibleStatus,
    confirmation: visibleConfirmation,
    retryPolling,
    openSkipConfirmation,
    cancelSkipConfirmation,
    confirmSkipNotification,
  }
}

function applyObservation(
  observation: PollingObservation,
  attemptId: string,
  candidateRef: { current: RecoveryCandidate | null },
  invalidateConfirmation: () => void,
) {
  if (observation.kind === 'progress' || observation.kind === 'invalidate') {
    candidateRef.current = null
    invalidateConfirmation()
    return
  }

  const current = candidateRef.current
  if (current && current.attemptId === attemptId && current.receiptId === observation.receiptId) {
    candidateRef.current = {
      ...current,
      observations: current.observations + 1,
    }
    return
  }

  candidateRef.current = {
    attemptId,
    receiptId: observation.receiptId,
    observations: 1,
  }
  invalidateConfirmation()
}

function resolvePollingStatus(
  status: PollingUiStatus,
  candidate: RecoveryCandidate | null,
): PollingUiStatus {
  if (status.kind !== 'recoverable') {
    return status
  }

  const canSkip = Boolean(candidate && hasMinimumSkipObservations(candidate))
  return {
    kind: 'recoverable',
    canSkip,
    message: canSkip ? POLLING_MALFORMED_REPEATED_MESSAGE : POLLING_MALFORMED_MESSAGE,
  }
}

function consumePendingConfirmedSkip(
  pendingRef: { current: PendingConfirmedSkip | null },
  attemptId: string,
): number | undefined {
  const pending = pendingRef.current
  if (!pending) {
    return undefined
  }

  pendingRef.current = null
  if (pending.attemptId !== attemptId || !isSafeReceiptId(pending.receiptId)) {
    return undefined
  }

  return pending.receiptId
}

function readConnectedAttemptId(store: AppStore): string | null {
  const session = store.getState().session
  if (session.status !== 'connected' || !session.attemptId) {
    return null
  }

  return session.attemptId
}

function isEligibleRecoveryCandidate(
  candidate: RecoveryCandidate | null,
  attemptId: string,
): candidate is RecoveryCandidate {
  return Boolean(
    candidate &&
    candidate.attemptId === attemptId &&
    hasMinimumSkipObservations(candidate) &&
    isSafeReceiptId(candidate.receiptId),
  )
}

function hasMinimumSkipObservations(candidate: RecoveryCandidate): boolean {
  return candidate.observations >= MIN_CONFIRMED_SKIP_OBSERVATIONS
}

function matchesActiveConfirmation(
  active: SkipConfirmationTarget | null,
  captured: SkipConfirmationTarget,
): boolean {
  return Boolean(
    active &&
    active.operationId === captured.operationId &&
    active.attemptId === captured.attemptId &&
    active.receiptId === captured.receiptId,
  )
}
