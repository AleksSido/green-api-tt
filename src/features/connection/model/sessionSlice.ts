import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { sessionReset } from '@/shared/session/sessionReset'
import { mapConnectionErrorMessage, type ConnectionErrorCode } from './connectionError'

export type SessionStatus = 'disconnected' | 'connecting' | 'connected'

export type SessionState = {
  status: SessionStatus
  error: ConnectionErrorCode | null
  attemptId: string | null
}

type SessionRootState = {
  session: SessionState
}

const initialState: SessionState = {
  status: 'disconnected',
  error: null,
  attemptId: null,
}

export { sessionReset }

const sessionSlice = createSlice({
  name: 'session',
  initialState,
  reducers: {
    connectionStarted(state, action: PayloadAction<string>) {
      state.status = 'connecting'
      state.error = null
      state.attemptId = action.payload
    },
    connectionSucceeded(state, action: PayloadAction<string>) {
      if (state.attemptId !== action.payload) {
        return
      }

      state.status = 'connected'
      state.error = null
    },
    connectionFailed(
      state,
      action: PayloadAction<{ attemptId: string; error: ConnectionErrorCode }>,
    ) {
      if (state.attemptId !== action.payload.attemptId) {
        return
      }

      state.status = 'disconnected'
      state.error = action.payload.error
      state.attemptId = null
    },
  },
  extraReducers: (builder) => {
    builder.addCase(sessionReset, () => initialState)
  },
})

export const { connectionStarted, connectionSucceeded, connectionFailed } = sessionSlice.actions
export const sessionReducer = sessionSlice.reducer

export function selectIsConnected(state: SessionRootState): boolean {
  return state.session.status === 'connected'
}

export function selectSessionAttemptId(state: SessionRootState): string | null {
  return state.session.attemptId
}

export function selectIsConnecting(state: SessionRootState): boolean {
  return state.session.status === 'connecting'
}

export function selectConnectionErrorMessage(state: SessionRootState): string | undefined {
  return state.session.error ? mapConnectionErrorMessage(state.session.error) : undefined
}
