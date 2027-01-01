import { configureStore } from '@reduxjs/toolkit'
import type { Middleware, ThunkAction, UnknownAction } from '@reduxjs/toolkit'
import { chatReducer } from '@/entities/chat/model/chatSlice'
import { sessionReducer } from '@/features/connection/model/sessionSlice'
import { createClientManager, type ApiDependencies } from '@/shared/api/clientManager'
import { greenApi } from '@/shared/api/greenApi'

export type CreateAppStoreOptions = {
  extraMiddleware?: readonly Middleware[]
}

export function createAppStore(
  dependencies: ApiDependencies = {
    clientManager: createClientManager(),
  },
  options: CreateAppStoreOptions = {},
) {
  return configureStore({
    reducer: {
      session: sessionReducer,
      chat: chatReducer,
      [greenApi.reducerPath]: greenApi.reducer,
    },
    middleware: (getDefaultMiddleware) => {
      const middleware = getDefaultMiddleware({
        thunk: {
          extraArgument: dependencies,
        },
      }).concat(greenApi.middleware)

      const extraMiddleware = options.extraMiddleware
      if (!extraMiddleware || extraMiddleware.length === 0) {
        return middleware
      }

      return middleware.concat(extraMiddleware)
    },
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
