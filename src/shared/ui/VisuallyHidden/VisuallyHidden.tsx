import type { HTMLAttributes, ReactNode } from 'react'
import styles from './VisuallyHidden.module.css'

type VisuallyHiddenProps = HTMLAttributes<HTMLElement> & {
  as?: 'span' | 'div' | 'p'
  children: ReactNode
}

export function VisuallyHidden({
  as: Tag = 'span',
  children,
  className,
  ...rest
}: VisuallyHiddenProps) {
  return (
    <Tag className={[styles.root, className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </Tag>
  )
}
