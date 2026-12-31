import { Button } from '@/shared/ui/Button/Button'
import styles from './EmptyConversation.module.css'

type EmptyConversationProps = {
  title: string
  actionLabel?: string
  onAction?: () => void
}

export function EmptyConversation({ title, actionLabel, onAction }: EmptyConversationProps) {
  return (
    <div className={styles.empty}>
      <h1 className={styles.title}>{title}</h1>
      {actionLabel && onAction ? (
        <Button type="button" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  )
}
