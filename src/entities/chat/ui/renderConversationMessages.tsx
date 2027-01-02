import { Message, MessageSeparator } from '@chatscope/chat-ui-kit-react'
import type { ReactNode } from 'react'
import { formatLocalDaySeparator, formatLocalTime } from '@/shared/lib/dateTime'
import { VisuallyHidden } from '@/shared/ui/VisuallyHidden/VisuallyHidden'
import { getOutgoingStatusText } from '../model/messageStatus'
import type { ChatMessage } from '../model/types'
import styles from './ConversationMessages.module.css'

const OUTGOING_SENDER_LABEL = 'Вы'

export function renderConversationMessages(
  messages: ChatMessage[],
  incomingSenderName: string,
): ReactNode[] {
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
    const senderName = message.direction === 'outgoing' ? OUTGOING_SENDER_LABEL : incomingSenderName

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
        <Message.Header className={styles.senderHeader}>
          <VisuallyHidden>{senderName}</VisuallyHidden>
        </Message.Header>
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
