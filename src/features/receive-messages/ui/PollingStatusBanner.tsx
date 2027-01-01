import { Button } from '@/shared/ui/Button/Button'
import type { PollingUiStatus } from '../model/pollingError'
import styles from './PollingStatusBanner.module.css'

type PollingStatusBannerProps = {
  status: PollingUiStatus
  onRetry: () => void
  onSkip: () => void
}

export function PollingStatusBanner({ status, onRetry, onSkip }: PollingStatusBannerProps) {
  if (status.kind === 'ok') {
    return null
  }

  const showRetry = (status.kind === 'paused' && status.canRetry) || status.kind === 'recoverable'
  const showSkip = status.kind === 'recoverable' && status.canSkip
  const busy = status.kind === 'recovering' || status.kind === 'retrying'

  return (
    <div className={styles.banner} role="status" aria-busy={busy || undefined}>
      <p className={styles.message}>{status.message}</p>
      {showRetry || showSkip ? (
        <div className={styles.actions}>
          {showRetry ? (
            <Button className={styles.retry} type="button" onClick={onRetry}>
              Повторить
            </Button>
          ) : null}
          {showSkip ? (
            <Button className={styles.skip} type="button" onClick={onSkip}>
              Пропустить уведомление
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
