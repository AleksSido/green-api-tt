import { useState } from 'react'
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
import type { ChatOutletContext } from './chatOutletContext'
import styles from './ChatPage.module.css'

export function ChatPage() {
  const dispatch = useAppDispatch()
  const conversations = useAppSelector(selectConversations)
  const selectedChatMatch = useMatch({ path: '/chat/:chatId', end: true })
  const [isNewChatOpen, setIsNewChatOpen] = useState(false)
  const {
    status: pollingStatus,
    confirmation,
    retryPolling,
    openSkipConfirmation,
    cancelSkipConfirmation,
    confirmSkipNotification,
  } = useNotificationPolling()
  const hasSelection = Boolean(selectedChatMatch)
  const outletContext: ChatOutletContext = {
    openNewChat: () => {
      cancelSkipConfirmation()
      setIsNewChatOpen(true)
    },
  }

  function openNewChatDialog() {
    cancelSkipConfirmation()
    setIsNewChatOpen(true)
  }

  return (
    <div className={styles.shell}>
      <PollingStatusBanner
        status={pollingStatus}
        onRetry={retryPolling}
        onSkip={() => {
          if (!isNewChatOpen) {
            openSkipConfirmation()
          }
        }}
      />
      <div className={styles.page} data-has-selection={hasSelection ? 'true' : 'false'}>
        <aside className={styles.sidebar} aria-label="Чаты">
          <header className={styles.sidebarHeader}>
            <h1 className={styles.sidebarTitle}>Чаты</h1>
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
          onConfirm={confirmSkipNotification}
        />
      </div>
    </div>
  )
}
