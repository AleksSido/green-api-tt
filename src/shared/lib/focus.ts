export function isElementVisible(element: HTMLElement): boolean {
  if (!element.isConnected) {
    return false
  }

  let current: HTMLElement | null = element
  while (current) {
    if (current.hidden) {
      return false
    }

    const style = window.getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false
    }

    current = current.parentElement
  }

  return true
}

export function focusVisibleElement(element: HTMLElement | null | undefined): boolean {
  if (!element || !isElementVisible(element)) {
    return false
  }

  element.focus()
  return document.activeElement === element
}

export function hasOpenModal(): boolean {
  return Boolean(document.querySelector('dialog[open]'))
}
