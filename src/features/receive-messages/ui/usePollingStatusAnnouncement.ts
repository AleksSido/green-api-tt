import { useEffect, useRef, useState } from 'react'
import type { PollingUiStatus } from '../model/pollingError'

const RECOVERY_ANNOUNCEMENT = 'Получение сообщений восстановлено.'

export function usePollingStatusAnnouncement(status: PollingUiStatus): string {
  const [announcement, setAnnouncement] = useState('')
  const previousMessageRef = useRef('')
  const interruptedRef = useRef(false)

  useEffect(() => {
    if (status.kind === 'ok') {
      previousMessageRef.current = ''
      if (interruptedRef.current) {
        interruptedRef.current = false
        setAnnouncement(RECOVERY_ANNOUNCEMENT)
      }
      return
    }

    interruptedRef.current = true

    if (status.kind === 'retrying') {
      return
    }

    if (status.message === previousMessageRef.current) {
      return
    }

    previousMessageRef.current = status.message
    setAnnouncement(status.message)
  }, [status])

  return announcement
}
