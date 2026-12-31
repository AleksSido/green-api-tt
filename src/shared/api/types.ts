export type Credentials = {
  idInstance: string
  apiTokenInstance: string
}

export type InstanceState =
  'authorized' | 'notAuthorized' | 'blocked' | 'suspended' | 'starting' | 'pendingPassword'

export type InstanceStateResponse = {
  stateInstance: InstanceState
}

export type ApiError =
  | { kind: 'invalidInput' }
  | { kind: 'aborted' }
  | { kind: 'network' }
  | { kind: 'http'; status: number }
  | { kind: 'invalidResponse' }
  | { kind: 'clientUnavailable' }
  | { kind: 'unknown' }
