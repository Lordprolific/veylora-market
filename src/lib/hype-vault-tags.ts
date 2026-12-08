// VeyLora's wire labels wrap the existing SDK payload without changing the
// receive key, encrypted note, or the version used by the stored journal.
export const VEYLORA_RECEIVE_PREFIX = 'veylorar1.'
export const VEYLORA_PAYMENT_PREFIX = 'veylorap1.'
const sdkReceivePrefix = 'gloamr1.'
const sdkPaymentPrefix = 'gloam2t.'
const maxSdkPaymentCodeLength = 6000
export const MAX_PAYMENT_CODE_LENGTH = maxSdkPaymentCodeLength + VEYLORA_PAYMENT_PREFIX.length - sdkPaymentPrefix.length

function translate(value: unknown, from: string, to: string) {
  if (typeof value !== 'string' || !value.startsWith(from)) return value
  return to + value.slice(from.length)
}
const sdkTagPattern = /^gloamr1\.[A-Za-z0-9_-]{121,122}$/
const sdkPaymentPattern = /^gloam2t\.[A-Za-z0-9_.-]+$/
export function sdkReceiveTag(value: unknown): string | null {
  const tag = translate(value, VEYLORA_RECEIVE_PREFIX, sdkReceivePrefix)
  return typeof tag === 'string' && sdkTagPattern.test(tag) ? tag : null
}
export function sdkPaymentCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > MAX_PAYMENT_CODE_LENGTH) return null
  const code = translate(value, VEYLORA_PAYMENT_PREFIX, sdkPaymentPrefix)
  return typeof code === 'string' && code.length <= maxSdkPaymentCodeLength && sdkPaymentPattern.test(code) ? code : null
}
export function veyloraReceiveTag(tag: string): string {
  const native = sdkReceiveTag(tag)
  if (!native) throw new Error('Invalid VeyLora receive tag.')
  return VEYLORA_RECEIVE_PREFIX + native.slice(sdkReceivePrefix.length)
}
export function veyloraPaymentCode(code: string): string {
  const native = sdkPaymentCode(code)
  if (!native) throw new Error('Invalid encrypted VeyLora payment code.')
  return VEYLORA_PAYMENT_PREFIX + native.slice(sdkPaymentPrefix.length)
}
