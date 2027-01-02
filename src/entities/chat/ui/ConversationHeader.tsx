import { Link } from 'react-router'
import { getConversationTitle } from '../model/conversationDisplay'
import type { Conversation } from '../model/types'
import { ChatAvatar } from './ChatAvatar'
import styles from './ConversationHeader.module.css'

type ConversationHeaderProps = {
  conversation: Conversation
  creationNumber: number
}

export function ConversationHeader({ conversation, creationNumber }: ConversationHeaderProps) {
  const title = getConversationTitle(conversation, creationNumber)

  return (
    <header className={styles.header}>
      <Link className={styles.back} to="/chat" aria-label="Назад">
        ←
      </Link>
      <ChatAvatar conversation={conversation} creationNumber={creationNumber} />
      <h1 className={styles.title}>{title}</h1>
    </header>
  )
}
