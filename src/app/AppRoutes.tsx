import { Navigate, Route, Routes } from 'react-router'
import { ChatPage } from '@/pages/ChatPage/ChatPage'
import { LoginPage } from '@/pages/LoginPage/LoginPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/chat" element={<ChatPage />}>
        <Route index element={<h1>Выберите чат</h1>} />
        <Route path=":chatId" element={<h1>Диалог</h1>} />
      </Route>
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
