import { Navigate, useParams } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import {
  selectConversationById,
  selectConversationMessages,
  selectConversations,
} from '@/entities/chat/model/chatSelectors'
import { getConversationTitle } from '@/entities/chat/model/conversationDisplay'
import { ConversationHeader } from '@/entities/chat/ui/ConversationHeader'
import { MessageComposer } from '@/features/send-message/ui/MessageComposer'
import styles from './ChatConversation.module.css'
import { ConversationHistory } from './ConversationHistory'
import { useConversationHeadingFocus } from './useChatNavigationFocus'

export function ChatConversation() {
  const { chatId } = useParams()
  const conversations = useAppSelector(selectConversations)
  const conversation = useAppSelector((state) => selectConversationById(state, chatId))
  const messages = useAppSelector((state) => selectConversationMessages(state, chatId))
  const headingRef = useConversationHeadingFocus(conversation?.id)

  if (!conversation) {
    return <Navigate to="/chat" replace />
  }

  const creationIndex = conversations.findIndex((item) => item.id === conversation.id)
  const creationNumber = creationIndex + 1
  const incomingSenderName = getConversationTitle(conversation, creationNumber)

  return (
    <section className={styles.conversation} aria-label="Диалог">
      <ConversationHeader
        conversation={conversation}
        creationNumber={creationNumber}
        headingRef={headingRef}
      />
      <div className={styles.panel}>
        <ConversationHistory
          conversationId={conversation.id}
          messages={messages}
          incomingSenderName={incomingSenderName}
        />
        <MessageComposer key={conversation.id} conversationId={conversation.id} />
      </div>
    </section>
  )
}
