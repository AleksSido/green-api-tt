import { connect } from '@/app/store/connectionThunks'
import { useAppDispatch, useAppSelector } from '@/app/store/hooks'
import {
  selectConnectionErrorMessage,
  selectIsConnecting,
} from '@/features/connection/model/sessionSlice'
import { CredentialsForm } from '@/features/connection/ui/CredentialsForm'
import type { Credentials } from '@/shared/api/types'
import styles from './LoginPage.module.css'

export function LoginPage() {
  const dispatch = useAppDispatch()
  const isConnecting = useAppSelector(selectIsConnecting)
  const connectionError = useAppSelector(selectConnectionErrorMessage)

  function handleSubmit(credentials: Credentials) {
    void dispatch(connect(credentials))
  }

  return (
    <main className={styles.page}>
      <section className={styles.surface}>
        <img className={styles.icon} src="/favicon.svg" alt="" width={56} height={56} />
        <h1 className={styles.title}>GREEN-API Chat</h1>
        <p className={styles.subtitle}>Подключение к Telegram</p>
        <CredentialsForm
          onSubmit={handleSubmit}
          isConnecting={isConnecting}
          connectionError={connectionError}
        />
      </section>
    </main>
  )
}
