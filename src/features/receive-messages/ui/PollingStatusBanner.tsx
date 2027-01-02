import type { Ref } from 'react'
import { Button } from '@/shared/ui/Button/Button'
import { VisuallyHidden } from '@/shared/ui/VisuallyHidden/VisuallyHidden'
import type { PollingUiStatus } from '../model/pollingError'
import styles from './PollingStatusBanner.module.css'
import { usePollingStatusAnnouncement } from './usePollingStatusAnnouncement'

type PollingStatusBannerProps = {
  status: PollingUiStatus
  onRetry: () => void
  onSkip: () => void
  retryButtonRef?: Ref<HTMLButtonElement>
  skipButtonRef?: Ref<HTMLButtonElement>
}

export function PollingStatusBanner({
  status,
  onRetry,
  onSkip,
  retryButtonRef,
  skipButtonRef,
}: PollingStatusBannerProps) {
  const announcement = usePollingStatusAnnouncement(status)
  const showRetry = (status.kind === 'paused' && status.canRetry) || status.kind === 'recoverable'
  const showSkip = status.kind === 'recoverable' && status.canSkip
  const busy = status.kind === 'recovering' || status.kind === 'retrying'

  return (
    <>
      <VisuallyHidden
        as="div"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        aria-label="Состояние получения сообщений"
      >
        {announcement}
      </VisuallyHidden>
      {status.kind === 'ok' ? null : (
        <div className={styles.banner} aria-busy={busy || undefined}>
          <p className={styles.message}>{status.message}</p>
          {showRetry || showSkip ? (
            <div className={styles.actions}>
              {showRetry ? (
                <Button
                  ref={retryButtonRef}
                  className={styles.retry}
                  type="button"
                  onClick={onRetry}
                >
                  Повторить
                </Button>
              ) : null}
              {showSkip ? (
                <Button ref={skipButtonRef} className={styles.skip} type="button" onClick={onSkip}>
                  Пропустить уведомление
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </>
  )
}
