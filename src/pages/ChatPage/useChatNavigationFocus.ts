import { useLayoutEffect, useRef, type RefObject } from 'react'
import { focusVisibleElement } from '@/shared/lib/focus'

export function useConversationHeadingFocus(conversationId: string | undefined) {
  const headingRef = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    if (!conversationId) {
      return
    }

    focusVisibleElement(headingRef.current)
  }, [conversationId])

  return headingRef
}

export function useChatListFocus(options: {
  hasSelection: boolean
  selectedChatId: string | undefined
  chatsHeadingRef: RefObject<HTMLHeadingElement | null>
}) {
  const { hasSelection, selectedChatId, chatsHeadingRef } = options
  const previousSelectionRef = useRef<string | undefined>(undefined)
  const didRestoreListFocusRef = useRef(false)

  useLayoutEffect(() => {
    if (hasSelection) {
      previousSelectionRef.current = selectedChatId
      didRestoreListFocusRef.current = false
      return
    }

    const previousSelection = previousSelectionRef.current
    previousSelectionRef.current = undefined

    if (previousSelection) {
      const previousLink = document.querySelector<HTMLElement>(
        `[data-conversation-id="${CSS.escape(previousSelection)}"]`,
      )
      if (focusVisibleElement(previousLink)) {
        didRestoreListFocusRef.current = true
        return
      }
    }

    if (!didRestoreListFocusRef.current) {
      focusVisibleElement(chatsHeadingRef.current)
      didRestoreListFocusRef.current = true
    }
  }, [chatsHeadingRef, hasSelection, selectedChatId])
}
