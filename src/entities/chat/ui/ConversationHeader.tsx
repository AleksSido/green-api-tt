import { Link } from 'react-router'
import { getConversationTitle } from '../model/conversationDisplay'
import type { Conversation } from '../model/types'
import { ChatAvatar } from './ChatAvatar'
import styles from './ConversationHeader.module.css'

type ConversationHeaderProps = {
  conversation: Conversation
}

export function ConversationHeader({ conversation }: ConversationHeaderProps) {
  const title = getConversationTitle(conversation)

  return (
    <header className={styles.header}>
      <Link className={styles.back} to="/chat" aria-label="Назад">
        ←
      </Link>
      <ChatAvatar conversation={conversation} />
      <h1 className={styles.title}>{title}</h1>
    </header>
  )
}
