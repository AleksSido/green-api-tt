import { useOutletContext } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import { selectConversations } from '@/entities/chat/model/chatSelectors'
import { EmptyConversation } from '@/entities/chat/ui/EmptyConversation'
import type { ChatOutletContext } from './chatOutletContext'

export function ChatIndex() {
  const conversations = useAppSelector(selectConversations)
  const { openNewChat } = useOutletContext<ChatOutletContext>()

  if (conversations.length === 0) {
    return (
      <EmptyConversation title="Начните общение" actionLabel="Новый чат" onAction={openNewChat} />
    )
  }

  return <EmptyConversation title="Выберите чат" />
}
