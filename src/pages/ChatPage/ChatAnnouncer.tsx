import { VisuallyHidden } from '@/shared/ui/VisuallyHidden/VisuallyHidden'
import { useChatAnnouncements } from './useChatAnnouncements'

type ChatAnnouncerProps = {
  selectedChatId: string | undefined
}

export function ChatAnnouncer({ selectedChatId }: ChatAnnouncerProps) {
  const { politeAnnouncement, urgentAnnouncement } = useChatAnnouncements(selectedChatId)

  return (
    <>
      <VisuallyHidden
        as="div"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label="Новые сообщения"
      >
        {politeAnnouncement}
      </VisuallyHidden>
      <VisuallyHidden
        as="div"
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        aria-label="Ошибки отправки"
      >
        {urgentAnnouncement}
      </VisuallyHidden>
    </>
  )
}
