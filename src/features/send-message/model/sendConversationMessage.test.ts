import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppStore } from '@/app/store/store'
import {
  conversationAdded,
  draftChanged,
  outgoingMessageFailed,
  outgoingMessageQueued,
} from '@/entities/chat/model/chatSlice'
import { greenApi } from '@/shared/api/greenApi'
import {
  abortableResponse,
  deferred,
  installMockFetch,
  jsonResponse,
  pendingUntilAbort,
  readMethodName,
  unexpectedFetch,
} from '@/test/fetchGuard'
import {
  CHAT_A,
  CHAT_B,
  CREDENTIAL_MARKERS,
  FAKE_CREDENTIALS,
  PHONE_A,
  PHONE_B,
} from '@/test/fixtures'
import { containsMarker } from '@/test/hygiene'
import { cleanupTestStore, connectSession, createTestStore } from '@/test/store'
import { sendConversationMessage } from './sendConversationMessage'

let activeStore: AppStore | undefined

async function openConnectedChat() {
  const context = createTestStore()
  activeStore = context.store
  await connectSession(context.store)
  context.store.dispatch(conversationAdded({ chatId: CHAT_A, phoneNumber: PHONE_A }))
  context.store.dispatch(conversationAdded({ chatId: CHAT_B, phoneNumber: PHONE_B }))
  const [first, second] = context.store.getState().chat.conversations
  context.store.dispatch(draftChanged({ conversationId: first!.id, draft: 'исходный текст' }))
  context.store.dispatch(draftChanged({ conversationId: second!.id, draft: 'другой черновик' }))
  return { ...context, firstId: first!.id, secondId: second!.id }
}

describe('sendConversationMessage', () => {
  afterEach(() => {
    if (activeStore) {
      cleanupTestStore(activeStore)
      activeStore = undefined
    }
    vi.useRealTimers()
  })

  it('prevents double submission and applies a late success to the original conversation', async () => {
    const { store, firstId, secondId } = await openConnectedChat()
    const pending = deferred<Response>()
    let sendCalls = 0

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'sendMessage') {
        sendCalls += 1
        return abortableResponse(call.signal, pending.promise)
      }
      unexpectedFetch(call)
    })

    const firstSend = store.dispatch(sendConversationMessage(firstId))
    await Promise.resolve()
    const secondSend = store.dispatch(sendConversationMessage(firstId))
    store.dispatch(draftChanged({ conversationId: firstId, draft: 'новый черновик' }))
    pending.resolve(jsonResponse({ idMessage: 'OUT-1' }))
    await Promise.all([firstSend, secondSend])

    const original = store.getState().chat.conversations.find((item) => item.id === firstId)
    const other = store.getState().chat.conversations.find((item) => item.id === secondId)
    expect(sendCalls).toBe(1)
    expect(original?.messages).toHaveLength(1)
    expect(original?.messages[0]?.status).toBe('accepted')
    expect(original?.draft).toBe('новый черновик')
    expect(other?.draft).toBe('другой черновик')
  })

  it('leaves pending state after a failed send and does not resend automatically', async () => {
    const { store, firstId, captured } = await openConnectedChat()
    let sendCalls = 0

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'sendMessage') {
        sendCalls += 1
        return jsonResponse({ message: 'RAW_ERROR_DETAIL_MARKER' }, 403)
      }
      unexpectedFetch(call)
    })

    await store.dispatch(sendConversationMessage(firstId))
    const message = store.getState().chat.conversations[0]?.messages[0]
    expect(sendCalls).toBe(1)
    expect(message?.status).toBe('failed')
    expect(store.getState().chat.conversations[0]?.draft).toBe('исходный текст')
    expect(captured.some((action) => outgoingMessageQueued.match(action))).toBe(true)
    expect(captured.some((action) => outgoingMessageFailed.match(action))).toBe(true)
    expect(captured.some((action) => greenApi.endpoints.sendMessage.matchPending(action))).toBe(
      true,
    )
    expect(captured.some((action) => greenApi.endpoints.sendMessage.matchRejected(action))).toBe(
      true,
    )
    expect(
      containsMarker(store.getState(), [
        'RAW_ERROR_DETAIL_MARKER',
        FAKE_CREDENTIALS.apiTokenInstance,
      ]),
    ).toBe(false)
    expect(containsMarker(captured, CREDENTIAL_MARKERS)).toBe(false)
  })

  it('ignores a stale completion after disconnect so the next session stays empty', async () => {
    const { store, firstId } = await openConnectedChat()
    const pending = deferred<Response>()

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'sendMessage') {
        return abortableResponse(call.signal, pending.promise)
      }
      if (readMethodName(call.url) === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const send = store.dispatch(sendConversationMessage(firstId))
    await Promise.resolve()
    cleanupTestStore(store)
    pending.resolve(jsonResponse({ idMessage: 'LATE-1' }))
    await send

    expect(store.getState().session.status).toBe('disconnected')
    expect(store.getState().chat.conversations).toHaveLength(0)

    await connectSession(store)
    expect(store.getState().chat.conversations).toHaveLength(0)
  })

  it('marks a send timeout as uncertain, keeps the draft and does not resend', async () => {
    vi.useFakeTimers()
    const { store, firstId } = await openConnectedChat()
    let sendCalls = 0

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'sendMessage') {
        sendCalls += 1
        return pendingUntilAbort(call.signal)
      }
      unexpectedFetch(call)
    })

    const send = store.dispatch(sendConversationMessage(firstId))
    try {
      await Promise.resolve()
      expect(store.getState().chat.conversations[0]?.messages[0]?.status).toBe('pending')

      await vi.advanceTimersByTimeAsync(19_999)
      expect(store.getState().chat.conversations[0]?.messages[0]?.status).toBe('pending')

      await vi.advanceTimersByTimeAsync(1)
      await send

      const conversation = store.getState().chat.conversations[0]
      expect(sendCalls).toBe(1)
      expect(conversation?.messages[0]?.status).toBe('uncertain')
      expect(conversation?.draft).toBe('исходный текст')
      expect(conversation?.messages[0]?.status).not.toBe('pending')
    } finally {
      await send.catch(() => undefined)
    }
  })

  it.each([
    { status: 504, expected: 'uncertain' },
    { status: 400, expected: 'failed' },
  ] as const)(
    'classifies HTTP $status as $expected without retrying',
    async ({ status, expected }) => {
      const { store, firstId } = await openConnectedChat()
      let sendCalls = 0

      installMockFetch((call) => {
        if (readMethodName(call.url) === 'sendMessage') {
          sendCalls += 1
          return jsonResponse({ message: 'RAW_ERROR_DETAIL_MARKER' }, status)
        }
        unexpectedFetch(call)
      })

      await store.dispatch(sendConversationMessage(firstId))
      const conversation = store.getState().chat.conversations[0]
      expect(sendCalls).toBe(1)
      expect(conversation?.messages[0]?.status).toBe(expected)
      expect(conversation?.draft).toBe('исходный текст')
    },
  )

  it('does not display a late send timeout after disconnect', async () => {
    vi.useFakeTimers()
    const { store, firstId } = await openConnectedChat()

    installMockFetch((call) => {
      if (readMethodName(call.url) === 'sendMessage') {
        return pendingUntilAbort(call.signal)
      }
      if (readMethodName(call.url) === 'getStateInstance') {
        return jsonResponse({ stateInstance: 'authorized' })
      }
      unexpectedFetch(call)
    })

    const send = store.dispatch(sendConversationMessage(firstId))
    try {
      await Promise.resolve()
      cleanupTestStore(store)
      await vi.advanceTimersByTimeAsync(20_000)
      await send

      expect(store.getState().session.status).toBe('disconnected')
      expect(store.getState().chat.conversations).toHaveLength(0)
    } finally {
      await send.catch(() => undefined)
    }
  })
})
