export function isCanonicalPhoneNumber(phoneNumber: string): boolean {
  return /^[1-9]\d{0,14}$/.test(phoneNumber)
}
