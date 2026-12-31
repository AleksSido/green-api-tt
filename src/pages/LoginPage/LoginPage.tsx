import { CredentialsForm } from '@/features/connection/ui/CredentialsForm'
import styles from './LoginPage.module.css'

export function LoginPage() {
  return (
    <main className={styles.page}>
      <section className={styles.surface}>
        <img className={styles.icon} src="/favicon.svg" alt="" width={56} height={56} />
        <h1 className={styles.title}>GREEN-API Chat</h1>
        <p className={styles.subtitle}>Подключение к Telegram</p>
        <CredentialsForm />
      </section>
    </main>
  )
}
