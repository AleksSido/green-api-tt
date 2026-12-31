import { NavLink } from 'react-router'
import { getConversationTitle } from '../model/conversationDisplay'
import type { Conversation } from '../model/types'
import { ChatAvatar } from './ChatAvatar'
import styles from './ChatListItem.module.css'

type ChatListItemProps = {
  conversation: Conversation
}

export function ChatListItem({ conversation }: ChatListItemProps) {
  const title = getConversationTitle(conversation)

  return (
    <li>
      <NavLink
        to={`/chat/${conversation.id}`}
        className={({ isActive }) =>
          [styles.item, isActive ? styles.active : ''].filter(Boolean).join(' ')
        }
      >
        <ChatAvatar conversation={conversation} />
        <span className={styles.title}>{title}</span>
      </NavLink>
    </li>
  )
}
