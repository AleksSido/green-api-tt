import { memo } from 'react'
import { NavLink } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import { formatLocalPreviewTime } from '@/shared/lib/dateTime'
import { selectConversationPreviewById } from '../model/chatSelectors'
import { getConversationTitle } from '../model/conversationDisplay'
import type { Conversation } from '../model/types'
import { ChatAvatar } from './ChatAvatar'
import styles from './ChatListItem.module.css'

type ChatListItemProps = {
  conversation: Conversation
  creationNumber: number
}

export const ChatListItem = memo(function ChatListItem({
  conversation,
  creationNumber,
}: ChatListItemProps) {
  const title = getConversationTitle(conversation, creationNumber)
  const preview = useAppSelector((state) => selectConversationPreviewById(state, conversation.id))

  return (
    <li>
      <NavLink
        to={`/chat/${conversation.id}`}
        data-conversation-id={conversation.id}
        className={({ isActive }) =>
          [styles.item, isActive ? styles.active : ''].filter(Boolean).join(' ')
        }
      >
        <ChatAvatar conversation={conversation} creationNumber={creationNumber} />
        <span className={styles.body}>
          <span className={styles.row}>
            <span className={styles.title}>{title}</span>
            {preview ? (
              <span className={styles.time}>{formatLocalPreviewTime(preview.timestamp)}</span>
            ) : null}
          </span>
          {preview ? <span className={styles.preview}>{preview.text}</span> : null}
        </span>
      </NavLink>
    </li>
  )
})
