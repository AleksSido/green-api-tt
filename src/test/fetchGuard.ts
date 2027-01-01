export type FetchCall = {
  url: string
  method: string
  body: string | undefined
  signal: AbortSignal | undefined
  headers: Record<string, string>
}

type FetchHandler = (call: FetchCall) => Response | Promise<Response>

const originalFetch = globalThis.fetch
let unexpectedCalls: string[] = []

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function emptyResponse(): Response {
  return new Response('', { status: 200 })
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}

export function pendingUntilAbort(signal?: AbortSignal): Promise<Response> {
  return abortableResponse(signal, new Promise<Response>(() => undefined))
}

export function stalledBodyUntilAbort(signal?: AbortSignal, status = 200): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = () => {
        try {
          controller.error(abortError())
        } catch {
          // The stream may already be closed after abort or cancel.
        }
      }

      if (!signal) {
        return
      }

      if (signal.aborted) {
        fail()
        return
      }

      signal.addEventListener('abort', fail, { once: true })
    },
  })

  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function delayedHeadersThenStalledBody(
  signal: AbortSignal | undefined,
  headersReady: Promise<void>,
): Promise<Response> {
  return abortableResponse(
    signal,
    headersReady.then(() => stalledBodyUntilAbort(signal)),
  )
}

export function abortableResponse(
  signal: AbortSignal | undefined,
  response: Response | Promise<Response>,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    let settled = false

    const finish = (callback: () => void) => {
      if (settled) {
        return
      }

      settled = true
      signal?.removeEventListener('abort', onAbort)
      callback()
    }

    const onAbort = () => {
      finish(() => {
        reject(abortError())
      })
    }

    if (signal?.aborted) {
      onAbort()
      return
    }

    signal?.addEventListener('abort', onAbort, { once: true })
    Promise.resolve(response).then(
      (value) => {
        finish(() => {
          resolve(value)
        })
      },
      (reason: unknown) => {
        finish(() => {
          reject(reason)
        })
      },
    )
  })
}

export function installBlockingFetch(): void {
  unexpectedCalls = []
  globalThis.fetch = async (input) => {
    recordUnexpected(readRequestUrl(input))
    throw new TypeError('Blocked unexpected fetch')
  }
}

export function installMockFetch(handler: FetchHandler): FetchCall[] {
  const calls: FetchCall[] = []

  globalThis.fetch = async (input, init) => {
    const call = readFetchCall(input, init)
    calls.push(call)

    try {
      return await handler(call)
    } catch (error) {
      if (isUnexpectedFetch(error)) {
        recordUnexpected(call.url)
      }
      throw error
    }
  }

  return calls
}

export function unexpectedFetch(call: FetchCall): never {
  throw new UnexpectedFetchError(describeCall(call))
}

export function assertNoUnexpectedFetch(): void {
  if (unexpectedCalls.length === 0) {
    return
  }

  const details = unexpectedCalls.join(', ')
  unexpectedCalls = []
  throw new Error(`Unexpected fetch: ${details}`)
}

export function restoreFetch(): void {
  globalThis.fetch = originalFetch
  unexpectedCalls = []
}

export function readMethodName(url: string): string | undefined {
  const match = /\/waInstance[^/]+\/([^/?]+)/.exec(url)
  return match?.[1]
}

export function readReceiptId(url: string): string | undefined {
  const match = /\/deleteNotification\/[^/]+\/([^/?]+)/.exec(url)
  return match?.[1]
}

function recordUnexpected(url: string): void {
  unexpectedCalls.push(describeUrl(url))
}

function describeCall(call: FetchCall): string {
  return `${call.method} ${describeUrl(call.url)}`
}

function describeUrl(url: string): string {
  const methodName = readMethodName(url)
  return methodName ?? 'unknown'
}

function readFetchCall(input: RequestInfo | URL, init?: RequestInit): FetchCall {
  const url = readRequestUrl(input)
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const body = typeof init?.body === 'string' ? init.body : undefined
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined)

  return {
    url,
    method,
    body,
    signal: signal ?? undefined,
    headers: readHeaders(init?.headers ?? (input instanceof Request ? input.headers : undefined)),
  }
}

function readRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') {
    return input
  }

  if (input instanceof URL) {
    return input.href
  }

  return input.url
}

function readHeaders(headers: HeadersInit | undefined): Record<string, string> {
  if (!headers) {
    return {}
  }

  if (headers instanceof Headers) {
    return Object.fromEntries(headers.entries())
  }

  if (Array.isArray(headers)) {
    return Object.fromEntries(headers)
  }

  return { ...headers }
}

function isUnexpectedFetch(error: unknown): boolean {
  return error instanceof UnexpectedFetchError
}

class UnexpectedFetchError extends Error {
  constructor(detail: string) {
    super(`Unexpected fetch: ${detail}`)
    this.name = 'UnexpectedFetchError'
  }
}
