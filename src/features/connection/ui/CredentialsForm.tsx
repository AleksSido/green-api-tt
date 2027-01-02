import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { Credentials } from '@/shared/api/types'
import { Button } from '@/shared/ui/Button/Button'
import { EyeIcon } from '@/shared/ui/icons/EyeIcon'
import { EyeOffIcon } from '@/shared/ui/icons/EyeOffIcon'
import { TextField } from '@/shared/ui/TextField/TextField'
import {
  normalizeCredentials,
  validateCredentialField,
  validateCredentials,
  type CredentialErrors,
  type CredentialField,
} from '../model/validateCredentials'
import styles from './CredentialsForm.module.css'

export type CredentialsFormProps = {
  onSubmit?: (credentials: Credentials) => void
  isConnecting?: boolean
  connectionError?: string
}

export function CredentialsForm({
  onSubmit,
  isConnecting = false,
  connectionError,
}: CredentialsFormProps) {
  const [idInstance, setIdInstance] = useState('')
  const [apiTokenInstance, setApiTokenInstance] = useState('')
  const [errors, setErrors] = useState<CredentialErrors>({})
  const [isTokenVisible, setIsTokenVisible] = useState(false)
  const idInstanceRef = useRef<HTMLInputElement>(null)
  const apiTokenInstanceRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    idInstanceRef.current?.focus()
  }, [])

  function updateFieldError(field: CredentialField, value: string) {
    const message = validateCredentialField(field, value)
    setErrors((current) => {
      const next = { ...current }
      if (message) {
        next[field] = message
      } else {
        delete next[field]
      }
      return next
    })
  }

  function handleIdInstanceChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value
    setIdInstance(value)
    if (errors.idInstance) {
      updateFieldError('idInstance', value)
    }
  }

  function handleApiTokenInstanceChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value
    setApiTokenInstance(value)
    if (errors.apiTokenInstance) {
      updateFieldError('apiTokenInstance', value)
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isConnecting) {
      return
    }

    const nextErrors = validateCredentials({ idInstance, apiTokenInstance })
    setErrors(nextErrors)

    if (nextErrors.idInstance) {
      idInstanceRef.current?.focus()
      return
    }

    if (nextErrors.apiTokenInstance) {
      apiTokenInstanceRef.current?.focus()
      return
    }

    onSubmit?.(normalizeCredentials({ idInstance, apiTokenInstance }))
  }

  return (
    <form
      className={styles.form}
      noValidate
      aria-busy={isConnecting || undefined}
      onSubmit={handleSubmit}
    >
      <TextField
        ref={idInstanceRef}
        id="idInstance"
        name="idInstance"
        label="ID инстанса"
        placeholder="idInstance"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        required
        disabled={isConnecting}
        value={idInstance}
        error={errors.idInstance}
        onChange={handleIdInstanceChange}
        onBlur={() => updateFieldError('idInstance', idInstance)}
      />
      <TextField
        ref={apiTokenInstanceRef}
        id="apiTokenInstance"
        name="apiTokenInstance"
        label="API-токен"
        placeholder="apiTokenInstance"
        type={isTokenVisible ? 'text' : 'password'}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        required
        disabled={isConnecting}
        value={apiTokenInstance}
        error={errors.apiTokenInstance}
        onChange={handleApiTokenInstanceChange}
        onBlur={() => updateFieldError('apiTokenInstance', apiTokenInstance)}
        trailing={
          <button
            type="button"
            className={styles.visibilityToggle}
            aria-label={isTokenVisible ? 'Скрыть API-токен' : 'Показать API-токен'}
            disabled={isConnecting}
            onClick={() => setIsTokenVisible((visible) => !visible)}
          >
            {isTokenVisible ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        }
      />
      {connectionError ? (
        <p className={styles.connectionError} role="alert">
          {connectionError}
        </p>
      ) : null}
      <Button
        className={styles.submit}
        type="submit"
        loading={isConnecting}
        loadingText="Подключение..."
        disabled={isConnecting}
      >
        Подключиться
      </Button>
    </form>
  )
}
