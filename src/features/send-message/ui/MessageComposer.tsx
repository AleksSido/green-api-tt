import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { useAppDispatch, useAppSelector } from '@/app/store/hooks'
import {
  selectConversationDraft,
  selectConversationHasPendingSend,
} from '@/entities/chat/model/chatSelectors'
import { draftChanged } from '@/entities/chat/model/chatSlice'
import { SendIcon } from '@/shared/ui/icons/SendIcon'
import {
  countMessageCharacters,
  isBlankMessage,
  MAX_MESSAGE_CHARACTERS,
} from '@/shared/lib/messageText'
import visuallyHiddenStyles from '@/shared/ui/VisuallyHidden/VisuallyHidden.module.css'
import { sendConversationMessage } from '../model/sendConversationMessage'
import styles from './MessageComposer.module.css'

type MessageComposerProps = {
  conversationId: string
}

const MAX_TEXTAREA_HEIGHT_PX = 128
const MIN_TEXTAREA_HEIGHT_PX = 44
const COMPOSER_HINT = 'Нажмите Enter, чтобы отправить. Shift+Enter добавляет новую строку.'

export function MessageComposer({ conversationId }: MessageComposerProps) {
  const dispatch = useAppDispatch()
  const draft = useAppSelector((state) => selectConversationDraft(state, conversationId))
  const hasPendingSend = useAppSelector((state) =>
    selectConversationHasPendingSend(state, conversationId),
  )
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const composingRef = useRef(false)
  const errorId = useId()
  const hintId = useId()
  const characterCount = countMessageCharacters(draft)
  const isOverLimit = characterCount > MAX_MESSAGE_CHARACTERS
  const canSend = !hasPendingSend && !isBlankMessage(draft) && !isOverLimit
  const describedBy = isOverLimit ? `${hintId} ${errorId}` : hintId

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) {
      return
    }

    function resizeTextarea() {
      if (!textarea) {
        return
      }

      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, readMaxTextareaHeight())}px`
    }

    resizeTextarea()
    window.addEventListener('resize', resizeTextarea)
    return () => {
      window.removeEventListener('resize', resizeTextarea)
    }
  }, [draft])

  function submitDraft() {
    if (!canSend) {
      return
    }

    void dispatch(sendConversationMessage(conversationId))
    textareaRef.current?.focus()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    submitDraft()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) {
      return
    }

    if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) {
      return
    }

    event.preventDefault()

    if (event.repeat) {
      return
    }

    submitDraft()
  }

  return (
    <form className={styles.composer} onSubmit={handleSubmit}>
      <p className={visuallyHiddenStyles.root} id={hintId}>
        {COMPOSER_HINT}
      </p>
      {isOverLimit ? (
        <p className={styles.error} id={errorId} role="alert">
          Сообщение не должно превышать {MAX_MESSAGE_CHARACTERS} символов.
        </p>
      ) : null}
      <div className={styles.row}>
        <label className={visuallyHiddenStyles.root} htmlFor={`message-draft-${conversationId}`}>
          Текст сообщения
        </label>
        <textarea
          ref={textareaRef}
          id={`message-draft-${conversationId}`}
          className={styles.input}
          name="message"
          rows={1}
          value={draft}
          placeholder="Введите сообщение..."
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={isOverLimit || undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            dispatch(draftChanged({ conversationId, draft: event.target.value }))
          }}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
        />
        <button className={styles.send} type="submit" aria-label="Отправить" disabled={!canSend}>
          <SendIcon />
        </button>
      </div>
    </form>
  )
}

function readMaxTextareaHeight(): number {
  const viewportLimit = Math.floor(window.innerHeight * 0.28)
  return Math.max(MIN_TEXTAREA_HEIGHT_PX, Math.min(MAX_TEXTAREA_HEIGHT_PX, viewportLimit))
}
