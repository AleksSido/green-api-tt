import { getConversationTitle } from '@/entities/chat/model/conversationDisplay'
import { getOutgoingStatusText } from '@/entities/chat/model/messageStatus'
import type { ChatMessage, Conversation, OutgoingMessageStatus } from '@/entities/chat/model/types'

// Wait briefly so a rapid burst can be grouped, then keep the text long enough to inspect.
export const ANNOUNCEMENT_BURST_WINDOW_MS = 150
export const ANNOUNCEMENT_HOLD_MS = 4000
export const ANNOUNCEMENT_GAP_MS = 50

export type ChatAnnouncementSnapshot = {
  conversations: Conversation[] | undefined
  incomingIds: Set<string>
  outgoingStatuses: Map<string, OutgoingMessageStatus | undefined>
  messageLists: Map<string, readonly ChatMessage[]>
}

export type ChatPoliteAnnouncement = {
  conversationId: string
  title: string
  isActive: boolean
  text: string
}

export type ChatUrgentAnnouncement = {
  conversationId: string
  title: string
  isActive: boolean
  statusText: string
}

export type ChatAnnouncementBatch = {
  polite: ChatPoliteAnnouncement[]
  urgent: ChatUrgentAnnouncement[]
}

export function createChatAnnouncementSnapshot(): ChatAnnouncementSnapshot {
  return {
    conversations: undefined,
    incomingIds: new Set(),
    outgoingStatuses: new Map(),
    messageLists: new Map(),
  }
}

export function collectChatAnnouncements(
  conversations: Conversation[],
  selectedChatId: string | undefined,
  snapshot: ChatAnnouncementSnapshot,
  announceNewEvents: boolean,
): ChatAnnouncementBatch {
  const polite: ChatPoliteAnnouncement[] = []
  const urgent: ChatUrgentAnnouncement[] = []

  if (snapshot.conversations === conversations) {
    return { polite, urgent }
  }

  const seenConversationIds = new Set<string>()

  conversations.forEach((conversation, index) => {
    seenConversationIds.add(conversation.id)
    const previousMessages = snapshot.messageLists.get(conversation.id)

    if (previousMessages === conversation.messages) {
      return
    }

    const title = getConversationTitle(conversation, index + 1)
    const isActive = conversation.id === selectedChatId

    for (const message of conversation.messages) {
      if (message.direction === 'incoming') {
        collectIncomingAnnouncement(
          message,
          conversation.id,
          title,
          isActive,
          snapshot,
          announceNewEvents,
          polite,
        )
        continue
      }

      collectOutgoingAnnouncement(
        message,
        conversation.id,
        title,
        isActive,
        snapshot,
        announceNewEvents,
        urgent,
      )
    }

    snapshot.messageLists.set(conversation.id, conversation.messages)
  })

  for (const conversationId of snapshot.messageLists.keys()) {
    if (!seenConversationIds.has(conversationId)) {
      snapshot.messageLists.delete(conversationId)
    }
  }

  snapshot.conversations = conversations
  return { polite, urgent }
}

export function formatPoliteAnnouncements(events: ChatPoliteAnnouncement[]): string {
  return groupAnnouncementsByConversation(events)
    .map((group) => formatPoliteGroup(group))
    .join(' ')
}

export function formatUrgentAnnouncement(event: ChatUrgentAnnouncement): string {
  return event.isActive ? event.statusText : `${event.statusText} ${event.title}`
}

function collectIncomingAnnouncement(
  message: ChatMessage,
  conversationId: string,
  title: string,
  isActive: boolean,
  snapshot: ChatAnnouncementSnapshot,
  announceNewEvents: boolean,
  polite: ChatPoliteAnnouncement[],
) {
  if (snapshot.incomingIds.has(message.id)) {
    return
  }

  snapshot.incomingIds.add(message.id)

  if (!announceNewEvents) {
    return
  }

  polite.push({
    conversationId,
    title,
    isActive,
    text: message.text,
  })
}

function collectOutgoingAnnouncement(
  message: ChatMessage,
  conversationId: string,
  title: string,
  isActive: boolean,
  snapshot: ChatAnnouncementSnapshot,
  announceNewEvents: boolean,
  urgent: ChatUrgentAnnouncement[],
) {
  const previousStatus = snapshot.outgoingStatuses.get(message.id)
  snapshot.outgoingStatuses.set(message.id, message.status)

  if (!announceNewEvents) {
    return
  }

  if (message.status !== 'failed' && message.status !== 'uncertain') {
    return
  }

  if (previousStatus === 'failed' || previousStatus === 'uncertain') {
    return
  }

  const statusText = getOutgoingStatusText(message)
  if (!statusText) {
    return
  }

  urgent.push({
    conversationId,
    title,
    isActive,
    statusText,
  })
}

function groupAnnouncementsByConversation(
  events: ChatPoliteAnnouncement[],
): ChatPoliteAnnouncement[][] {
  const groups: ChatPoliteAnnouncement[][] = []
  const indexByConversation = new Map<string, number>()

  for (const event of events) {
    const existingIndex = indexByConversation.get(event.conversationId)
    if (existingIndex === undefined) {
      indexByConversation.set(event.conversationId, groups.length)
      groups.push([event])
      continue
    }

    groups[existingIndex]?.push(event)
  }

  return groups
}

function formatPoliteGroup(group: ChatPoliteAnnouncement[]): string {
  const first = group[0]
  if (!first) {
    return ''
  }

  if (group.length === 1) {
    return first.isActive ? `${first.title}: ${first.text}` : `Новое сообщение от ${first.title}`
  }

  return `${first.title} — ${formatNewMessageCount(group.length)}`
}

function formatNewMessageCount(count: number): string {
  const mod10 = count % 10
  const mod100 = count % 100

  if (mod10 === 1 && mod100 !== 11) {
    return `${count} новое сообщение`
  }

  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} новых сообщения`
  }

  return `${count} новых сообщений`
}
