import { Button } from '@/shared/ui/Button/Button'
import type { PollingUiStatus } from '../model/pollingError'
import styles from './PollingStatusBanner.module.css'

type PollingStatusBannerProps = {
  status: PollingUiStatus
  onRetry: () => void
}

export function PollingStatusBanner({ status, onRetry }: PollingStatusBannerProps) {
  if (status.kind === 'ok') {
    return null
  }

  return (
    <div className={styles.banner} role="status">
      <p className={styles.message}>{status.message}</p>
      {status.kind === 'paused' && status.canRetry ? (
        <Button className={styles.retry} type="button" onClick={onRetry}>
          Повторить
        </Button>
      ) : null}
    </div>
  )
}
