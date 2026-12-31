import { Navigate, Outlet, Route, Routes } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import { selectIsConnected } from '@/features/connection/model/sessionSlice'
import { ChatConversation } from '@/pages/ChatPage/ChatConversation'
import { ChatIndex } from '@/pages/ChatPage/ChatIndex'
import { ChatPage } from '@/pages/ChatPage/ChatPage'
import { LoginPage } from '@/pages/LoginPage/LoginPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route path="/chat" element={<ChatPage />}>
          <Route index element={<ChatIndex />} />
          <Route path=":chatId" element={<ChatConversation />} />
        </Route>
      </Route>
      <Route path="*" element={<HomeRedirect />} />
    </Routes>
  )
}

function HomeRedirect() {
  const isConnected = useAppSelector(selectIsConnected)
  return <Navigate to={isConnected ? '/chat' : '/login'} replace />
}

function GuestRoute() {
  const isConnected = useAppSelector(selectIsConnected)

  if (isConnected) {
    return <Navigate to="/chat" replace />
  }

  return <Outlet />
}

function ProtectedRoute() {
  const isConnected = useAppSelector(selectIsConnected)

  if (!isConnected) {
    return <Navigate to="/login" replace />
  }

  return <Outlet />
}
