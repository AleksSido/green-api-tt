import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

const originalDialogMethods: {
  showModal?: HTMLDialogElement['showModal']
  close?: HTMLDialogElement['close']
} = {}
let originalScrollBy: typeof Element.prototype.scrollBy | undefined
let dialogStubbed = false
let scrollByStubbed = false

export function setupDomSuite(): void {
  beforeEach(() => {
    installDialogStubs()
    installScrollByStub()
  })

  afterEach(() => {
    cleanup()
    restoreDialogStubs()
    restoreScrollByStub()
  })
}

function installDialogStubs(): void {
  const prototype = HTMLDialogElement.prototype

  if (typeof prototype.showModal === 'function' && typeof prototype.close === 'function') {
    return
  }

  originalDialogMethods.showModal = prototype.showModal
  originalDialogMethods.close = prototype.close
  dialogStubbed = true

  prototype.showModal = function showModal() {
    this.setAttribute('open', '')
  }
  prototype.close = function close() {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
}

function restoreDialogStubs(): void {
  if (!dialogStubbed) {
    return
  }

  const prototype = HTMLDialogElement.prototype
  if (originalDialogMethods.showModal) {
    prototype.showModal = originalDialogMethods.showModal
  } else {
    delete (prototype as { showModal?: unknown }).showModal
  }

  if (originalDialogMethods.close) {
    prototype.close = originalDialogMethods.close
  } else {
    delete (prototype as { close?: unknown }).close
  }

  originalDialogMethods.showModal = undefined
  originalDialogMethods.close = undefined
  dialogStubbed = false
}

function installScrollByStub(): void {
  if (typeof Element.prototype.scrollBy === 'function' && !scrollByThrows()) {
    return
  }

  originalScrollBy = Element.prototype.scrollBy
  scrollByStubbed = true
  Element.prototype.scrollBy = function scrollBy(options?: ScrollToOptions | number, y?: number) {
    if (typeof options === 'number') {
      this.scrollLeft += options
      this.scrollTop += y ?? 0
      return
    }

    this.scrollLeft += options?.left ?? 0
    this.scrollTop += options?.top ?? 0
  }
}

function restoreScrollByStub(): void {
  if (!scrollByStubbed) {
    return
  }

  if (originalScrollBy) {
    Element.prototype.scrollBy = originalScrollBy
  }

  originalScrollBy = undefined
  scrollByStubbed = false
}

function scrollByThrows(): boolean {
  const element = document.createElement('div')
  try {
    element.scrollBy({ top: 0 })
    return false
  } catch {
    return true
  }
}
