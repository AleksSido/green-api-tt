import type { Ref } from 'react'
import { Link } from 'react-router'
import { getConversationTitle } from '../model/conversationDisplay'
import type { Conversation } from '../model/types'
import { ChatAvatar } from './ChatAvatar'
import styles from './ConversationHeader.module.css'

type ConversationHeaderProps = {
  conversation: Conversation
  creationNumber: number
  headingRef?: Ref<HTMLHeadingElement>
}

export function ConversationHeader({
  conversation,
  creationNumber,
  headingRef,
}: ConversationHeaderProps) {
  const title = getConversationTitle(conversation, creationNumber)

  return (
    <header className={styles.header}>
      <Link className={styles.back} to="/chat" aria-label="Назад">
        ←
      </Link>
      <ChatAvatar conversation={conversation} creationNumber={creationNumber} />
      <h1 ref={headingRef} className={styles.title} tabIndex={-1}>
        {title}
      </h1>
    </header>
  )
}
