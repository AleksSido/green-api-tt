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
import type { ClientManager } from '@/shared/api/clientManager'
import { greenApi } from '@/shared/api/greenApi'
import type { ApiError, Credentials } from '@/shared/api/types'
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
          mapApiErrorToConnectionError(sanitizeUnknownApiError(result.error)),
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
  return crypto.randomUUID()
}

function isAbortedQueryResult(result: { error?: unknown }): boolean {
  return isAbortLike(result.error) || isApiErrorKind(result.error, 'aborted')
}

function sanitizeUnknownApiError(error: unknown): ApiError {
  if (!isRecord(error) || typeof error.kind !== 'string') {
    return { kind: 'unknown' }
  }

  switch (error.kind) {
    case 'invalidInput':
    case 'aborted':
    case 'network':
    case 'invalidResponse':
    case 'clientUnavailable':
    case 'unknown':
      return { kind: error.kind }
    case 'http':
      if (typeof error.status === 'number' && Number.isInteger(error.status)) {
        return { kind: 'http', status: error.status }
      }
      return { kind: 'unknown' }
    default:
      return { kind: 'unknown' }
  }
}

function isAbortLike(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError') ||
    (isRecord(error) && error.name === 'AbortError')
  )
}

function isApiErrorKind(error: unknown, kind: ApiError['kind']): boolean {
  return isRecord(error) && error.kind === kind
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
