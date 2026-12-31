import { Navigate, useParams } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import { selectConversationById } from '@/entities/chat/model/chatSelectors'
import { ConversationHeader } from '@/entities/chat/ui/ConversationHeader'
import styles from './ChatConversation.module.css'

export function ChatConversation() {
  const { chatId } = useParams()
  const conversation = useAppSelector((state) => selectConversationById(state, chatId))

  if (!conversation) {
    return <Navigate to="/chat" replace />
  }

  return (
    <section className={styles.conversation} aria-label="Диалог">
      <ConversationHeader conversation={conversation} />
      <div className={styles.body}>
        <p className={styles.empty}>Сообщений пока нет</p>
      </div>
    </section>
  )
}
