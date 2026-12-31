export type Credentials = {
  idInstance: string
  apiTokenInstance: string
}

export type CredentialField = keyof Credentials

export type CredentialErrors = Partial<Record<CredentialField, string>>

export function normalizeCredentials(credentials: Credentials): Credentials {
  return {
    idInstance: credentials.idInstance.trim(),
    apiTokenInstance: credentials.apiTokenInstance.trim(),
  }
}

export function validateCredentialField(field: CredentialField, value: string): string | undefined {
  const trimmed = value.trim()

  if (field === 'idInstance') {
    if (trimmed === '') {
      return 'Введите ID инстанса'
    }

    if (!/^\d+$/.test(trimmed)) {
      return 'ID инстанса должен содержать только цифры'
    }

    return undefined
  }

  if (trimmed === '') {
    return 'Введите API-токен'
  }

  return undefined
}

export function validateCredentials(credentials: Credentials): CredentialErrors {
  const errors: CredentialErrors = {}
  const idInstanceError = validateCredentialField('idInstance', credentials.idInstance)
  const apiTokenInstanceError = validateCredentialField(
    'apiTokenInstance',
    credentials.apiTokenInstance,
  )

  if (idInstanceError) {
    errors.idInstance = idInstanceError
  }

  if (apiTokenInstanceError) {
    errors.apiTokenInstance = apiTokenInstanceError
  }

  return errors
}
