import { Message, MessageSeparator } from '@chatscope/chat-ui-kit-react'
import type { ReactNode } from 'react'
import { formatLocalDaySeparator } from '@/shared/lib/formatLocalDate'
import { formatLocalTime } from '@/shared/lib/formatLocalTime'
import { getOutgoingStatusText } from '../model/messageStatus'
import type { ChatMessage } from '../model/types'
import styles from './ConversationMessages.module.css'

export function renderConversationMessages(messages: ChatMessage[]): ReactNode[] {
  const elements: ReactNode[] = []
  let lastDay: string | null = null

  for (const message of messages) {
    const day = formatLocalDaySeparator(message.timestamp)
    if (day !== lastDay) {
      elements.push(<MessageSeparator key={`day-${day}-${message.id}`}>{day}</MessageSeparator>)
      lastDay = day
    }

    const sentTime = formatLocalTime(message.timestamp)
    const statusText = getOutgoingStatusText(message)

    elements.push(
      <Message
        key={message.id}
        model={{
          message: message.text,
          sentTime,
          direction: message.direction,
          position: 'single',
          type: 'text',
        }}
        type="text"
      >
        {statusText ? (
          <Message.Footer>
            <span className={styles.status}>{statusText}</span>
            <span className={styles.time}>{sentTime}</span>
          </Message.Footer>
        ) : (
          <Message.Footer sentTime={sentTime} />
        )}
      </Message>,
    )
  }

  return elements
}
