import { ChatContainer, MessageList } from '@chatscope/chat-ui-kit-react'
import { memo } from 'react'
import type { ChatMessage } from '@/entities/chat/model/types'
import messageStyles from '@/entities/chat/ui/ConversationMessages.module.css'
import { renderConversationMessages } from '@/entities/chat/ui/renderConversationMessages'
import styles from './ChatConversation.module.css'

type ConversationHistoryProps = {
  conversationId: string
  messages: ChatMessage[]
  incomingSenderName: string
}

export const ConversationHistory = memo(function ConversationHistory({
  conversationId,
  messages,
  incomingSenderName,
}: ConversationHistoryProps) {
  const hasMessages = messages.length > 0

  return (
    <div className={styles.messages} role="region" aria-label="История сообщений">
      {hasMessages ? (
        <ChatContainer className={styles.chatContainer}>
          <MessageList
            key={conversationId}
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
  )
})
