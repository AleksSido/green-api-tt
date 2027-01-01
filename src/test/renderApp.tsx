import { StrictMode } from 'react'
import { Provider } from 'react-redux'
import { MemoryRouter } from 'react-router'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import type { AppStore } from '@/app/store/store'

type RenderAppOptions = {
  store: AppStore
  initialEntries?: string[]
}

export function renderApp({ store, initialEntries = ['/login'] }: RenderAppOptions) {
  const user = userEvent.setup()
  const view = render(
    <StrictMode>
      <Provider store={store}>
        <MemoryRouter initialEntries={initialEntries}>
          <AppRoutes />
        </MemoryRouter>
      </Provider>
    </StrictMode>,
  )

  return { user, ...view }
}
