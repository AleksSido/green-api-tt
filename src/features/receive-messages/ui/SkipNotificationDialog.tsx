import { useEffect, useId, useRef } from 'react'
import { Button } from '@/shared/ui/Button/Button'
import type { SkipConfirmationTarget } from '../model/useNotificationPolling'
import styles from './SkipNotificationDialog.module.css'

type SkipNotificationDialogProps = {
  open: boolean
  confirmation: SkipConfirmationTarget | null
  onCancel: () => void
  onConfirm: (confirmation: SkipConfirmationTarget) => void
}

export function SkipNotificationDialog({
  open,
  confirmation,
  onCancel,
  onConfirm,
}: SkipNotificationDialogProps) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const openRef = useRef(open)
  const confirmedRef = useRef(false)
  const confirmationRef = useRef(confirmation)

  useEffect(() => {
    openRef.current = open
    confirmationRef.current = confirmation
    const dialog = dialogRef.current
    if (!dialog) {
      return
    }

    if (open) {
      if (!dialog.open) {
        confirmedRef.current = false
        restoreFocusRef.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null
        dialog.showModal()
        cancelRef.current?.focus()
      }
      return
    }

    if (dialog.open) {
      dialog.close()
    }
  }, [confirmation, open])

  function restoreFocus() {
    const restoreTarget = restoreFocusRef.current
    restoreFocusRef.current = null

    if (restoreTarget && restoreTarget.isConnected) {
      restoreTarget.focus()
    }
  }

  function closeDialog() {
    onCancel()
    restoreFocus()
  }

  function handleNativeClose() {
    if (openRef.current && !confirmedRef.current) {
      closeDialog()
    }
  }

  function handleConfirm() {
    if (confirmedRef.current) {
      return
    }

    const captured = confirmationRef.current
    if (!captured) {
      return
    }

    confirmedRef.current = true
    onConfirm(captured)
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClose={handleNativeClose}
      onCancel={(event) => {
        event.preventDefault()
        closeDialog()
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          closeDialog()
        }
      }}
    >
      <div className={styles.body}>
        <h2 className={styles.title} id={titleId}>
          Пропустить уведомление?
        </h2>
        <p className={styles.warning} id={descriptionId}>
          Уведомление будет удалено из очереди GREEN-API. Если оно содержит сообщение, получить его
          повторно из очереди не получится.
        </p>
        <div className={styles.actions}>
          <Button ref={cancelRef} className={styles.cancel} type="button" onClick={closeDialog}>
            Отмена
          </Button>
          <Button className={styles.confirm} type="button" onClick={handleConfirm}>
            Пропустить уведомление
          </Button>
        </div>
      </div>
    </dialog>
  )
}
