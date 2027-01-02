import type { Conversation } from '../model/types'
import {
  getConversationAvatarColor,
  getConversationAvatarLabel,
} from '../model/conversationDisplay'
import styles from './ChatAvatar.module.css'

type ChatAvatarProps = {
  conversation: Conversation
  creationNumber: number
}

export function ChatAvatar({ conversation, creationNumber }: ChatAvatarProps) {
  return (
    <span
      className={styles.avatar}
      style={{ backgroundColor: getConversationAvatarColor(conversation.id) }}
      aria-hidden="true"
    >
      {getConversationAvatarLabel(conversation, creationNumber)}
    </span>
  )
}
