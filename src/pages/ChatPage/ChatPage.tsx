import { useRef, useState } from 'react'
import { Outlet, useMatch } from 'react-router'
import { disconnect } from '@/app/store/connectionThunks'
import { useAppDispatch, useAppSelector } from '@/app/store/hooks'
import { selectConversations } from '@/entities/chat/model/chatSelectors'
import { ChatListItem } from '@/entities/chat/ui/ChatListItem'
import { NewChatDialog } from '@/features/create-chat/ui/NewChatDialog'
import { useNotificationPolling } from '@/features/receive-messages/model/useNotificationPolling'
import { PollingStatusBanner } from '@/features/receive-messages/ui/PollingStatusBanner'
import { SkipNotificationDialog } from '@/features/receive-messages/ui/SkipNotificationDialog'
import { Button } from '@/shared/ui/Button/Button'
import { ChatAnnouncer } from './ChatAnnouncer'
import type { ChatOutletContext } from './chatOutletContext'
import styles from './ChatPage.module.css'
import { useChatListFocus } from './useChatNavigationFocus'
import { usePollingRecoveryFocus } from './usePollingRecoveryFocus'

export function ChatPage() {
  const dispatch = useAppDispatch()
  const conversations = useAppSelector(selectConversations)
  const selectedChatMatch = useMatch({ path: '/chat/:chatId', end: true })
  const [isNewChatOpen, setIsNewChatOpen] = useState(false)
  const chatsHeadingRef = useRef<HTMLHeadingElement>(null)
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const skipButtonRef = useRef<HTMLButtonElement>(null)
  const {
    status: pollingStatus,
    confirmation,
    retryPolling,
    openSkipConfirmation,
    cancelSkipConfirmation,
    confirmSkipNotification,
  } = useNotificationPolling()
  const hasSelection = Boolean(selectedChatMatch)
  const selectedChatId = selectedChatMatch?.params.chatId
  const outletContext: ChatOutletContext = {
    openNewChat: () => {
      cancelSkipConfirmation()
      setIsNewChatOpen(true)
    },
  }

  useChatListFocus({
    hasSelection,
    selectedChatId,
    chatsHeadingRef,
  })
  const { markRetryStarted, markSkipConfirmed } = usePollingRecoveryFocus({
    status: pollingStatus,
    hasSelection,
    isNewChatOpen,
    confirmationOpen: Boolean(confirmation) && !isNewChatOpen,
    retryButtonRef,
    skipButtonRef,
    chatsHeadingRef,
  })

  function openNewChatDialog() {
    cancelSkipConfirmation()
    setIsNewChatOpen(true)
  }

  return (
    <div className={styles.shell}>
      <ChatAnnouncer selectedChatId={selectedChatId} />
      <PollingStatusBanner
        status={pollingStatus}
        retryButtonRef={retryButtonRef}
        skipButtonRef={skipButtonRef}
        onRetry={() => {
          markRetryStarted()
          retryPolling()
        }}
        onSkip={() => {
          if (!isNewChatOpen) {
            openSkipConfirmation()
          }
        }}
      />
      <div className={styles.page} data-has-selection={hasSelection ? 'true' : 'false'}>
        <aside className={styles.sidebar} aria-label="Чаты">
          <header className={styles.sidebarHeader}>
            <h1 ref={chatsHeadingRef} className={styles.sidebarTitle} tabIndex={-1}>
              Чаты
            </h1>
            <Button className={styles.newChat} type="button" onClick={openNewChatDialog}>
              Новый чат
            </Button>
          </header>
          <div className={styles.sidebarBody}>
            {conversations.length === 0 ? (
              <div className={styles.sidebarEmpty}>
                <p className={styles.sidebarEmptyTitle}>Начните общение</p>
                <Button type="button" onClick={openNewChatDialog}>
                  Новый чат
                </Button>
              </div>
            ) : (
              <nav aria-label="Список чатов">
                <ul className={styles.list}>
                  {conversations.map((conversation, index) => (
                    <ChatListItem
                      key={conversation.id}
                      conversation={conversation}
                      creationNumber={index + 1}
                    />
                  ))}
                </ul>
              </nav>
            )}
          </div>
          <div className={styles.sidebarFooter}>
            <Button
              className={styles.disconnect}
              type="button"
              onClick={() => dispatch(disconnect())}
            >
              Отключиться
            </Button>
          </div>
        </aside>
        <main className={styles.main}>
          <Outlet context={outletContext} />
        </main>
        <NewChatDialog open={isNewChatOpen} onClose={() => setIsNewChatOpen(false)} />
        <SkipNotificationDialog
          open={Boolean(confirmation) && !isNewChatOpen}
          confirmation={confirmation}
          onCancel={cancelSkipConfirmation}
          onConfirm={(captured) => {
            markSkipConfirmed()
            confirmSkipNotification(captured)
          }}
        />
      </div>
    </div>
  )
}
