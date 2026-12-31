import { Outlet } from 'react-router'
import { disconnect } from '@/app/store/connectionThunks'
import { useAppDispatch } from '@/app/store/hooks'
import { Button } from '@/shared/ui/Button/Button'
import styles from './ChatPage.module.css'

export function ChatPage() {
  const dispatch = useAppDispatch()

  return (
    <main className={styles.page}>
      <div className={styles.toolbar}>
        <Button className={styles.disconnect} type="button" onClick={() => dispatch(disconnect())}>
          Отключиться
        </Button>
      </div>
      <div className={styles.content}>
        <Outlet />
      </div>
    </main>
  )
}
