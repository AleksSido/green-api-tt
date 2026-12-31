import { configureStore } from '@reduxjs/toolkit'
import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit'
import { chatReducer } from '@/entities/chat/model/chatSlice'
import { sessionReducer } from '@/features/connection/model/sessionSlice'
import { createClientManager, type ApiDependencies } from '@/shared/api/clientManager'
import { greenApi } from '@/shared/api/greenApi'

export function createAppStore(
  dependencies: ApiDependencies = {
    clientManager: createClientManager(),
  },
) {
  return configureStore({
    reducer: {
      session: sessionReducer,
      chat: chatReducer,
      [greenApi.reducerPath]: greenApi.reducer,
    },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        thunk: {
          extraArgument: dependencies,
        },
      }).concat(greenApi.middleware),
    devTools: import.meta.env.DEV,
  })
}

export const store = createAppStore()

export type AppStore = typeof store
export type RootState = ReturnType<AppStore['getState']>
export type AppDispatch = AppStore['dispatch']
export type AppThunk<ReturnType = void> = ThunkAction<
  ReturnType,
  RootState,
  ApiDependencies,
  UnknownAction
>
