import { Outlet } from 'react-router'
import styles from './ChatPage.module.css'

export function ChatPage() {
  return (
    <main className={styles.page}>
      <Outlet />
    </main>
  )
}
