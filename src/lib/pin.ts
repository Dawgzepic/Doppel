/** SHA-256 hex digest of the lock PIN. The plaintext PIN is never stored. */
export const PIN_DIGEST = '98afa46d2cb8527f3919fa333790f7a0340a5ad81625c0789fbf2c3ef1537f72'

export const PIN_LENGTH = 6

export async function hashPin(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(pin)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function digestsMatch(left: string, right: string): boolean {
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  }
  return diff === 0
}

export async function verifyPinDigest(pin: string, digest: string): Promise<boolean> {
  const hashed = await hashPin(pin)
  return digestsMatch(hashed, digest)
}

export async function verifyEnteredPin(pin: string): Promise<boolean> {
  if (!/^\d{6}$/.test(pin)) return false
  return verifyPinDigest(pin, PIN_DIGEST)
}
