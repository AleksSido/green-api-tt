export const MAX_MESSAGE_CHARACTERS = 4096

export function countMessageCharacters(text: string): number {
  // Count Unicode code points so emoji and other astral characters are not double-counted.
  return Array.from(text).length
}

export function isBlankMessage(text: string): boolean {
  return text.trim() === ''
}

export function isSendableMessage(text: string): boolean {
  return !isBlankMessage(text) && countMessageCharacters(text) <= MAX_MESSAGE_CHARACTERS
}
