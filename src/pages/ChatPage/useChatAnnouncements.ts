import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from 'react-redux'
import { useAppSelector } from '@/app/store/hooks'
import type { AppStore } from '@/app/store/store'
import { selectSessionAttemptId } from '@/features/connection/model/sessionSlice'
import {
  ANNOUNCEMENT_BURST_WINDOW_MS,
  ANNOUNCEMENT_GAP_MS,
  ANNOUNCEMENT_HOLD_MS,
  collectChatAnnouncements,
  createChatAnnouncementSnapshot,
  formatPoliteAnnouncements,
  formatUrgentAnnouncement,
  type ChatAnnouncementSnapshot,
  type ChatPoliteAnnouncement,
  type ChatUrgentAnnouncement,
} from './chatAnnouncements'

type AnnouncementView = {
  polite: string
  urgent: string
}

type ChatAnnouncementSession = {
  start: () => void
  changeView: (selectedChatId: string | undefined) => void
  dispose: () => void
}

export function useChatAnnouncements(selectedChatId: string | undefined) {
  const store = useStore() as AppStore
  const attemptId = useAppSelector(selectSessionAttemptId)
  const [politeAnnouncement, setPoliteAnnouncement] = useState('')
  const [urgentAnnouncement, setUrgentAnnouncement] = useState('')
  const selectedChatIdRef = useRef(selectedChatId)
  const sessionRef = useRef<ChatAnnouncementSession | null>(null)
  const [announcementAttemptId, setAnnouncementAttemptId] = useState(attemptId)

  if (announcementAttemptId !== attemptId) {
    setAnnouncementAttemptId(attemptId)
    setPoliteAnnouncement('')
    setUrgentAnnouncement('')
  }

  useEffect(() => {
    if (!attemptId) {
      return
    }

    const session = createChatAnnouncementSession({
      store,
      getSelectedChatId: () => selectedChatIdRef.current,
      onChange: (view) => {
        setPoliteAnnouncement(view.polite)
        setUrgentAnnouncement(view.urgent)
      },
    })
    session.start()
    sessionRef.current = session

    return () => {
      session.dispose()
      if (sessionRef.current === session) {
        sessionRef.current = null
      }
    }
  }, [attemptId, store])

  useLayoutEffect(() => {
    selectedChatIdRef.current = selectedChatId
    sessionRef.current?.changeView(selectedChatId)
  }, [selectedChatId])

  return { politeAnnouncement, urgentAnnouncement }
}

function createChatAnnouncementSession(options: {
  store: AppStore
  getSelectedChatId: () => string | undefined
  onChange: (view: AnnouncementView) => void
}): ChatAnnouncementSession {
  const { store, getSelectedChatId, onChange } = options
  let snapshot: ChatAnnouncementSnapshot = createChatAnnouncementSnapshot()
  let currentViewChatId: string | undefined
  let started = false
  let disposed = false
  let unsubscribe: (() => void) | undefined
  let politeText = ''
  let urgentText = ''

  const politeChannel = createAnnouncementChannel<ChatPoliteAnnouncement>({
    takeNext: (pending) => ({ items: pending, rest: [] }),
    format: formatPoliteAnnouncements,
    setText: (text) => {
      politeText = text
      emit()
    },
  })
  const urgentChannel = createAnnouncementChannel<ChatUrgentAnnouncement>({
    takeNext: (pending) => ({ items: pending.slice(0, 1), rest: pending.slice(1) }),
    format: (events) => (events[0] ? formatUrgentAnnouncement(events[0]) : ''),
    setText: (text) => {
      urgentText = text
      emit()
    },
  })

  function emit() {
    if (disposed) {
      return
    }

    onChange({ polite: politeText, urgent: urgentText })
  }

  function start() {
    currentViewChatId = getSelectedChatId()
    collectChatAnnouncements(
      store.getState().chat.conversations,
      currentViewChatId,
      snapshot,
      false,
    )
    unsubscribe = store.subscribe(() => {
      if (disposed) {
        return
      }

      const batch = collectChatAnnouncements(
        store.getState().chat.conversations,
        getSelectedChatId(),
        snapshot,
        true,
      )
      if (batch.polite.length > 0) {
        politeChannel.enqueue(batch.polite)
      }
      if (batch.urgent.length > 0) {
        urgentChannel.enqueue(batch.urgent)
      }
    })
    started = true
  }

  function changeView(selectedChatId: string | undefined) {
    if (disposed || !started || currentViewChatId === selectedChatId) {
      return
    }

    currentViewChatId = selectedChatId
    politeChannel.reset()
    urgentChannel.reset()
  }

  function dispose() {
    disposed = true
    started = false
    unsubscribe?.()
    unsubscribe = undefined
    politeChannel.dispose()
    urgentChannel.dispose()
    snapshot = createChatAnnouncementSnapshot()
    politeText = ''
    urgentText = ''
  }

  return { start, changeView, dispose }
}

function createAnnouncementChannel<T>(options: {
  takeNext: (pending: T[]) => { items: T[]; rest: T[] }
  format: (items: T[]) => string
  setText: (text: string) => void
}) {
  let pending: T[] = []
  let burstTimer: number | null = null
  let holdTimer: number | null = null
  let gapTimer: number | null = null
  let generation = 0
  let showing = false

  function clearTimers() {
    if (burstTimer !== null) {
      window.clearTimeout(burstTimer)
    }
    if (holdTimer !== null) {
      window.clearTimeout(holdTimer)
    }
    if (gapTimer !== null) {
      window.clearTimeout(gapTimer)
    }
    burstTimer = null
    holdTimer = null
    gapTimer = null
  }

  function reset() {
    generation += 1
    pending = []
    showing = false
    clearTimers()
    options.setText('')
  }

  function enqueue(items: T[]) {
    pending.push(...items)
    scheduleFlush()
  }

  function scheduleFlush() {
    if (showing || burstTimer !== null || gapTimer !== null) {
      return
    }

    const scheduledGeneration = generation
    burstTimer = window.setTimeout(() => {
      burstTimer = null
      if (scheduledGeneration !== generation) {
        return
      }
      flush()
    }, ANNOUNCEMENT_BURST_WINDOW_MS)
  }

  function flush() {
    if (pending.length === 0) {
      return
    }

    const next = options.takeNext(pending)
    pending = next.rest
    showing = true
    options.setText(options.format(next.items))

    const scheduledGeneration = generation
    holdTimer = window.setTimeout(() => {
      holdTimer = null
      if (scheduledGeneration !== generation) {
        return
      }

      showing = false
      options.setText('')
      if (pending.length === 0) {
        return
      }

      gapTimer = window.setTimeout(() => {
        gapTimer = null
        if (scheduledGeneration !== generation) {
          return
        }
        flush()
      }, ANNOUNCEMENT_GAP_MS)
    }, ANNOUNCEMENT_HOLD_MS)
  }

  function dispose() {
    generation += 1
    pending = []
    showing = false
    clearTimers()
  }

  return { enqueue, reset, dispose }
}
