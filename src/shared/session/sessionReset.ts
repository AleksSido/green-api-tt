import { createAction } from '@reduxjs/toolkit'

// Shared so chat state can clear with the session without importing disconnect internals.
export const sessionReset = createAction('session/reset')
