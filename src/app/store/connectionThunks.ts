import { nanoid } from '@reduxjs/toolkit'
import {
  mapApiErrorToConnectionError,
  mapProviderStateToConnectionError,
  type ConnectionErrorCode,
} from '@/features/connection/model/connectionError'
import {
  connectionFailed,
  connectionStarted,
  connectionSucceeded,
  sessionReset,
} from '@/features/connection/model/sessionSlice'
import { isAbortError, normalizeApiError } from '@/shared/api/apiError'
import type { ClientManager } from '@/shared/api/clientManager'
import { greenApi } from '@/shared/api/greenApi'
import type { Credentials } from '@/shared/api/types'
import type { AppDispatch, AppThunk, RootState } from './store'

export function connect(credentials: Credentials): AppThunk<Promise<void>> {
  return async (dispatch, getState, extra) => {
    const { status } = getState().session
    if (status === 'connecting' || status === 'connected') {
      return
    }

    const attemptId = createAttemptId()
    dispatch(connectionStarted(attemptId))

    try {
      extra.clientManager.initialize({
        idInstance: credentials.idInstance.trim(),
        apiTokenInstance: credentials.apiTokenInstance.trim(),
      })
    } catch {
      releaseFailedAttempt(dispatch, getState, extra.clientManager, attemptId, 'unknown')
      return
    }

    const request = dispatch(
      greenApi.endpoints.getStateInstance.initiate(undefined, {
        subscribe: false,
        forceRefetch: true,
      }),
    )

    try {
      const result = await request

      if (!isCurrentAttempt(getState, attemptId)) {
        return
      }

      if (isAbortedQueryResult(result)) {
        releaseCancelledAttempt(dispatch, getState, extra.clientManager, attemptId)
        return
      }

      if (result.error) {
        releaseFailedAttempt(
          dispatch,
          getState,
          extra.clientManager,
          attemptId,
          mapApiErrorToConnectionError(normalizeApiError(result.error)),
        )
        return
      }

      if (result.data?.stateInstance === 'authorized') {
        dispatch(connectionSucceeded(attemptId))
        return
      }

      if (result.data?.stateInstance) {
        releaseFailedAttempt(
          dispatch,
          getState,
          extra.clientManager,
          attemptId,
          mapProviderStateToConnectionError(result.data.stateInstance),
        )
        return
      }

      releaseFailedAttempt(dispatch, getState, extra.clientManager, attemptId, 'unknown')
    } catch (error) {
      if (!isCurrentAttempt(getState, attemptId)) {
        return
      }

      if (isAbortLike(error)) {
        releaseCancelledAttempt(dispatch, getState, extra.clientManager, attemptId)
        return
      }

      releaseFailedAttempt(dispatch, getState, extra.clientManager, attemptId, 'unknown')
    } finally {
      request.unsubscribe()
    }
  }
}

export function disconnect(): AppThunk {
  return (dispatch, _getState, extra) => {
    // Invalidate first so a late completion cannot publish success, errors or cleanup.
    dispatch(sessionReset())
    abortRunningRequests(dispatch)
    dispatch(greenApi.util.resetApiState())
    extra.clientManager.clear()
  }
}

function releaseFailedAttempt(
  dispatch: AppDispatch,
  getState: () => RootState,
  clientManager: ClientManager,
  attemptId: string,
  error: ConnectionErrorCode,
) {
  if (!isCurrentAttempt(getState, attemptId)) {
    return
  }

  clientManager.clear()
  dispatch(greenApi.util.resetApiState())
  dispatch(connectionFailed({ attemptId, error }))
}

function releaseCancelledAttempt(
  dispatch: AppDispatch,
  getState: () => RootState,
  clientManager: ClientManager,
  attemptId: string,
) {
  if (!isCurrentAttempt(getState, attemptId)) {
    return
  }

  clientManager.clear()
  dispatch(greenApi.util.resetApiState())
  dispatch(sessionReset())
}

function abortRunningRequests(dispatch: AppDispatch) {
  const runningQueries = dispatch(greenApi.util.getRunningQueriesThunk())

  for (const query of runningQueries) {
    query.abort()
  }

  const runningMutations = dispatch(greenApi.util.getRunningMutationsThunk())

  for (const mutation of runningMutations) {
    mutation.abort()
  }
}

function isCurrentAttempt(getState: () => RootState, attemptId: string): boolean {
  return getState().session.attemptId === attemptId
}

function createAttemptId(): string {
  return nanoid()
}

function isAbortedQueryResult(result: { error?: unknown }): boolean {
  if (result.error === undefined) {
    return false
  }

  const normalized = normalizeApiError(result.error)
  if (normalized.kind === 'timeout') {
    return false
  }

  return normalized.kind === 'aborted' || isAbortError(result.error)
}

function isAbortLike(error: unknown): boolean {
  if (normalizeApiError(error).kind === 'timeout') {
    return false
  }

  return isAbortError(error)
}
