import { ChatContainer, MessageList } from '@chatscope/chat-ui-kit-react'
import { Navigate, useParams } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import {
  selectConversationById,
  selectConversationMessages,
  selectConversations,
} from '@/entities/chat/model/chatSelectors'
import { getConversationTitle } from '@/entities/chat/model/conversationDisplay'
import { ConversationHeader } from '@/entities/chat/ui/ConversationHeader'
import messageStyles from '@/entities/chat/ui/ConversationMessages.module.css'
import { renderConversationMessages } from '@/entities/chat/ui/renderConversationMessages'
import { MessageComposer } from '@/features/send-message/ui/MessageComposer'
import styles from './ChatConversation.module.css'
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
  const hasMessages = messages.length > 0

  return (
    <section className={styles.conversation} aria-label="Диалог">
      <ConversationHeader
        conversation={conversation}
        creationNumber={creationNumber}
        headingRef={headingRef}
      />
      <div className={styles.panel}>
        <div className={styles.messages} role="region" aria-label="История сообщений">
          {hasMessages ? (
            <ChatContainer className={styles.chatContainer}>
              <MessageList
                key={conversation.id}
                className={messageStyles.list}
                autoScrollToBottom
                autoScrollToBottomOnMount
                scrollBehavior="auto"
              >
                {renderConversationMessages(messages, incomingSenderName)}
              </MessageList>
            </ChatContainer>
          ) : (
            <div className={styles.empty}>
              <p className={styles.emptyText}>Сообщений пока нет</p>
            </div>
          )}
        </div>
        <MessageComposer key={conversation.id} conversationId={conversation.id} />
      </div>
    </section>
  )
}
