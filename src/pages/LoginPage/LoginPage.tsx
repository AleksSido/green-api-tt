import styles from './LoginPage.module.css'

export function LoginPage() {
  return (
    <main className={styles.page}>
      <section className={styles.surface}>
        <h1 className={styles.title}>GREEN-API Chat</h1>
        <p className={styles.subtitle}>Подключение к Telegram</p>
      </section>
    </main>
  )
}
