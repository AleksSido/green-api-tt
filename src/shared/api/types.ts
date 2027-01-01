import type { NormalizedNotification } from './notification'

export type Credentials = {
  idInstance: string
  apiTokenInstance: string
}

export type InstanceState =
  'authorized' | 'notAuthorized' | 'blocked' | 'suspended' | 'starting' | 'pendingPassword'

export type InstanceStateResponse = {
  stateInstance: InstanceState
}

export type CheckAccountResponse =
  { exist: false } | { exist: true; chatId: string; username?: string }

export type SendMessageRequest = {
  chatId: string
  message: string
}

export type SendMessageResponse = {
  idMessage: string
}

export type ReceiveNotificationResponse =
  | { kind: 'idle' }
  | { kind: 'notification'; receiptId: number; notification: NormalizedNotification }

export type DeleteNotificationResponse = {
  result: boolean
}

export type ApiError =
  | { kind: 'invalidInput' }
  | { kind: 'aborted' }
  | { kind: 'timeout' }
  | { kind: 'network' }
  | { kind: 'http'; status: number }
  | { kind: 'invalidResponse' }
  | { kind: 'clientUnavailable' }
  | { kind: 'unknown' }
