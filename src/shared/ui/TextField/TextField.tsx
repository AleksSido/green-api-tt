import type { ComponentPropsWithRef, ReactNode } from 'react'
import styles from './TextField.module.css'

type TextFieldProps = Omit<ComponentPropsWithRef<'input'>, 'id'> & {
  id: string
  label: string
  error?: string
  trailing?: ReactNode
}

export function TextField({
  id,
  label,
  error,
  trailing,
  className,
  'aria-describedby': ariaDescribedBy,
  ...inputProps
}: TextFieldProps) {
  const errorId = `${id}-error`
  const describedBy = [ariaDescribedBy, error ? errorId : undefined].filter(Boolean).join(' ')
  const inputClassName = [styles.input, trailing ? styles.inputWithTrailing : '', className]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.control}>
        <input
          {...inputProps}
          id={id}
          className={inputClassName}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        />
        {trailing ? <div className={styles.trailing}>{trailing}</div> : null}
      </div>
      {/* Reserve the message slot so validation cannot move later controls before a click finishes. */}
      <div className={styles.errorSlot}>
        {error ? (
          <p className={styles.error} id={errorId}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
