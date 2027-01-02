import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { PollingUiStatus } from '@/features/receive-messages/model/pollingError'
import { focusVisibleElement, hasOpenModal } from '@/shared/lib/focus'

type RecoveryFocusIntent = 'retry' | 'skip' | null

export function usePollingRecoveryFocus(options: {
  status: PollingUiStatus
  hasSelection: boolean
  isNewChatOpen: boolean
  confirmationOpen: boolean
  retryButtonRef: RefObject<HTMLButtonElement | null>
  skipButtonRef: RefObject<HTMLButtonElement | null>
  chatsHeadingRef: RefObject<HTMLHeadingElement | null>
}) {
  const {
    status,
    hasSelection,
    isNewChatOpen,
    confirmationOpen,
    retryButtonRef,
    skipButtonRef,
    chatsHeadingRef,
  } = options
  const intentRef = useRef<RecoveryFocusIntent>(null)
  const displacedFocusRef = useRef(false)

  useLayoutEffect(() => {
    if (!intentRef.current) {
      return
    }

    if (confirmationOpen || isNewChatOpen || hasOpenModal()) {
      return
    }

    if (status.kind === 'retrying' || status.kind === 'recovering') {
      if (document.activeElement === document.body) {
        displacedFocusRef.current = true
      }
      return
    }

    const intent = intentRef.current
    const userMovedElsewhere = userMovedFocusAway(retryButtonRef.current, skipButtonRef.current)
    intentRef.current = null

    if (!displacedFocusRef.current || userMovedElsewhere) {
      displacedFocusRef.current = false
      return
    }

    displacedFocusRef.current = false

    if (intent === 'retry' && focusVisibleElement(retryButtonRef.current)) {
      return
    }

    if (intent === 'skip' && focusVisibleElement(skipButtonRef.current)) {
      return
    }

    focusLogicalDestination(hasSelection, chatsHeadingRef.current)
  }, [
    chatsHeadingRef,
    confirmationOpen,
    hasSelection,
    isNewChatOpen,
    retryButtonRef,
    skipButtonRef,
    status,
  ])

  return {
    markRetryStarted() {
      intentRef.current = 'retry'
      displacedFocusRef.current = document.activeElement === retryButtonRef.current
    },
    markSkipConfirmed() {
      intentRef.current = 'skip'
      displacedFocusRef.current = true
    },
  }
}

function userMovedFocusAway(
  retryButton: HTMLButtonElement | null,
  skipButton: HTMLButtonElement | null,
): boolean {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) {
    return false
  }

  return active !== retryButton && active !== skipButton
}

function focusLogicalDestination(hasSelection: boolean, chatsHeading: HTMLHeadingElement | null) {
  if (hasSelection) {
    const conversationHeading = document.querySelector<HTMLElement>('[aria-label="Диалог"] h1')
    if (focusVisibleElement(conversationHeading)) {
      return
    }
  }

  focusVisibleElement(chatsHeading)
}
