import { createGreenApiClient, type GreenApiClient } from './greenApiClient'
import type { Credentials } from './types'

export type ClientManager = {
  initialize: (credentials: Credentials) => void
  getClient: () => GreenApiClient | null
  clear: () => void
}

export type ApiDependencies = {
  clientManager: ClientManager
}

export function createClientManager(): ClientManager {
  let client: GreenApiClient | null = null

  return {
    initialize(credentials) {
      // The client captures credentials privately. The manager keeps only that reference.
      client = createGreenApiClient(credentials)
    },
    getClient() {
      return client
    },
    clear() {
      client = null
    },
  }
}
