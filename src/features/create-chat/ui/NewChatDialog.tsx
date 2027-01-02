import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useAppSelector } from '@/app/store/hooks'
import { selectIsConnected } from '@/features/connection/model/sessionSlice'
import { Button } from '@/shared/ui/Button/Button'
import { TextField } from '@/shared/ui/TextField/TextField'
import { normalizePhoneNumber } from '../model/normalizePhone'
import { useRecipientLookup } from '../model/useRecipientLookup'
import styles from './NewChatDialog.module.css'

type NewChatDialogProps = {
  open: boolean
  onClose: () => void
}

export function NewChatDialog({ open, onClose }: NewChatDialogProps) {
  const navigate = useNavigate()
  const isConnected = useAppSelector(selectIsConnected)
  const { isPending, lookup, cancel } = useRecipientLookup()
  const titleId = useId()
  const hintId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const openRef = useRef(open)
  const [phoneNumber, setPhoneNumber] = useState('')
  const [fieldError, setFieldError] = useState<string>()
  const [formError, setFormError] = useState<string>()

  useEffect(() => {
    openRef.current = open
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) {
      return
    }

    if (open) {
      restoreFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null

      if (!dialog.open) {
        dialog.showModal()
      }

      inputRef.current?.focus()
      return
    }

    if (dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    return () => {
      cancel()
    }
  }, [cancel])

  useEffect(() => {
    if (!isConnected && open) {
      cancel()
      resetForm()
      onClose()
    }
  }, [cancel, isConnected, open, onClose])

  function resetForm() {
    setPhoneNumber('')
    setFieldError(undefined)
    setFormError(undefined)
  }

  function restoreFocus() {
    const restoreTarget = restoreFocusRef.current
    restoreFocusRef.current = null

    if (restoreTarget && restoreTarget.isConnected) {
      restoreTarget.focus()
    }
  }

  function closeDialog(restoreInvokerFocus = true) {
    cancel()
    resetForm()
    onClose()
    if (restoreInvokerFocus) {
      restoreFocus()
    } else {
      restoreFocusRef.current = null
    }
  }

  function handleNativeClose() {
    if (openRef.current) {
      closeDialog()
    }
  }

  function openResolvedConversation(conversationId: string) {
    closeDialog(false)

    if (window.location.pathname !== `/chat/${conversationId}`) {
      void navigate(`/chat/${conversationId}`)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isPending) {
      return
    }

    const normalized = normalizePhoneNumber(phoneNumber)
    if (!normalized.ok) {
      setFieldError(normalized.error)
      setFormError(undefined)
      inputRef.current?.focus()
      return
    }

    setFieldError(undefined)
    setFormError(undefined)

    const outcome = await lookup(normalized.phoneNumber)
    if (outcome.kind === 'cancelled') {
      return
    }

    if (outcome.kind === 'error') {
      setFormError(outcome.message)
      return
    }

    openResolvedConversation(outcome.conversationId)
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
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
      <form className={styles.form} noValidate onSubmit={handleSubmit}>
        <div className={styles.header}>
          <h2 className={styles.title} id={titleId}>
            Новый чат
          </h2>
          <button
            className={styles.close}
            type="button"
            aria-label="Закрыть"
            onClick={() => closeDialog()}
          >
            ×
          </button>
        </div>
        <p className={styles.hint} id={hintId}>
          Укажите номер в международном формате с кодом страны, например +7 999 123-45-67.
        </p>
        <TextField
          ref={inputRef}
          id="new-chat-phone"
          name="phoneNumber"
          label="Номер телефона"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={isPending}
          value={phoneNumber}
          error={fieldError}
          aria-describedby={hintId}
          onChange={(event) => {
            setPhoneNumber(event.target.value)
            if (fieldError) {
              setFieldError(undefined)
            }
            if (formError) {
              setFormError(undefined)
            }
          }}
        />
        {formError ? (
          <p className={styles.formError} role="alert">
            {formError}
          </p>
        ) : null}
        <div className={styles.actions}>
          <Button className={styles.cancel} type="button" onClick={() => closeDialog()}>
            Отмена
          </Button>
          <Button type="submit" loading={isPending} loadingText="Проверка..." disabled={isPending}>
            Создать чат
          </Button>
        </div>
      </form>
    </dialog>
  )
}
