import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useAppDispatch, useAppSelector } from '@/app/store/hooks'
import { selectIsConnected } from '@/features/connection/model/sessionSlice'
import { useLazyCheckAccountQuery } from '@/shared/api/greenApi'
import { Button } from '@/shared/ui/Button/Button'
import { TextField } from '@/shared/ui/TextField/TextField'
import {
  ACCOUNT_NOT_FOUND_MESSAGE,
  mapApiErrorToLookupError,
  mapLookupErrorMessage,
} from '../model/lookupError'
import { normalizePhoneNumber } from '../model/normalizePhone'
import {
  selectExistingConversationByPhone,
  selectOrCreateConversation,
} from '../model/selectOrCreateConversation'
import styles from './NewChatDialog.module.css'

type NewChatDialogProps = {
  open: boolean
  onClose: () => void
}

type LazyCheckAccountTrigger = ReturnType<typeof useLazyCheckAccountQuery>[0]
type LazyCheckAccountRequest = ReturnType<LazyCheckAccountTrigger>

export function NewChatDialog({ open, onClose }: NewChatDialogProps) {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const isConnected = useAppSelector(selectIsConnected)
  const [triggerCheckAccount] = useLazyCheckAccountQuery()
  const titleId = useId()
  const hintId = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)
  const attemptRef = useRef(0)
  const requestRef = useRef<LazyCheckAccountRequest | null>(null)
  const openRef = useRef(open)
  const connectedRef = useRef(isConnected)
  const pendingRef = useRef(false)
  const [phoneNumber, setPhoneNumber] = useState('')
  const [fieldError, setFieldError] = useState<string>()
  const [formError, setFormError] = useState<string>()
  const [isPending, setIsPending] = useState(false)

  openRef.current = open
  connectedRef.current = isConnected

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
      invalidateAttempt()
      abortPendingRequest()
    }
  }, [])

  useEffect(() => {
    if (!isConnected && open) {
      invalidateAttempt()
      abortPendingRequest()
      resetForm()
      onClose()
    }
  }, [isConnected, open, onClose])

  function invalidateAttempt() {
    attemptRef.current += 1
  }

  function abortPendingRequest() {
    const request = requestRef.current
    requestRef.current = null
    pendingRef.current = false
    request?.abort()
    request?.unsubscribe()
  }

  function resetForm() {
    setPhoneNumber('')
    setFieldError(undefined)
    setFormError(undefined)
    setIsPending(false)
  }

  function restoreFocus() {
    const restoreTarget = restoreFocusRef.current
    restoreFocusRef.current = null

    if (restoreTarget && restoreTarget.isConnected) {
      restoreTarget.focus()
    }
  }

  function closeDialog(restoreInvokerFocus = true) {
    invalidateAttempt()
    abortPendingRequest()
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

    if (pendingRef.current || isPending) {
      return
    }

    const normalized = normalizePhoneNumber(phoneNumber)
    if (!normalized.ok) {
      setFieldError(normalized.error)
      setFormError(undefined)
      inputRef.current?.focus()
      return
    }

    const existingId = dispatch(selectExistingConversationByPhone(normalized.phoneNumber))
    if (existingId) {
      openResolvedConversation(existingId)
      return
    }

    const attemptId = attemptRef.current + 1
    attemptRef.current = attemptId
    pendingRef.current = true
    setIsPending(true)
    setFieldError(undefined)
    setFormError(undefined)

    const request = triggerCheckAccount(normalized.phoneNumber)
    requestRef.current = request

    try {
      const result = await request

      if (!isCurrentAttempt(attemptId) || !openRef.current || !connectedRef.current) {
        return
      }

      if (result.error) {
        const errorCode = mapApiErrorToLookupError(result.error)
        if (errorCode) {
          setFormError(mapLookupErrorMessage(errorCode))
        }
        return
      }

      if (!result.data) {
        setFormError(mapLookupErrorMessage('unknown'))
        return
      }

      if (!result.data.exist) {
        setFormError(ACCOUNT_NOT_FOUND_MESSAGE)
        return
      }

      const resolution = dispatch(
        selectOrCreateConversation({
          chatId: result.data.chatId,
          phoneNumber: normalized.phoneNumber,
          username: result.data.username,
        }),
      )

      if (!isCurrentAttempt(attemptId) || !connectedRef.current) {
        return
      }

      if (resolution.kind === 'identityConflict') {
        setFormError(mapLookupErrorMessage('identityConflict'))
        return
      }

      if (resolution.kind !== 'resolved') {
        setFormError(mapLookupErrorMessage('unknown'))
        return
      }

      openResolvedConversation(resolution.conversationId)
    } catch (error) {
      if (!isCurrentAttempt(attemptId) || !openRef.current || !connectedRef.current) {
        return
      }

      const errorCode = mapApiErrorToLookupError(error)
      if (errorCode) {
        setFormError(mapLookupErrorMessage(errorCode))
      }
    } finally {
      if (requestRef.current === request) {
        request.unsubscribe()
        requestRef.current = null
      }

      if (isCurrentAttempt(attemptId)) {
        pendingRef.current = false
        setIsPending(false)
      }
    }
  }

  function isCurrentAttempt(attemptId: number): boolean {
    return attemptRef.current === attemptId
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
