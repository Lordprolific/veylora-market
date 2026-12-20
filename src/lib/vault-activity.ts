export type PaymentActivity = {
  id: string
  direction: 'sent' | 'received' | 'claimed'
  kind: 'invoice' | 'payment' | 'giveaway'
  amount: string
  asset?: 'USDC' | 'VEYLORA'
  at: number
  read?: boolean
}

export const vaultActivityChanged = 'veylora:private-payment-activity'

export function addPaymentActivity(history: PaymentActivity[] | undefined, entry: PaymentActivity) {
  const current = history ?? []
  if (current.some(item => item.id === entry.id)) return current
  return [entry, ...current].slice(0, 40)
}

export function readPaymentActivity(history: PaymentActivity[] | undefined, ids: readonly string[]) {
  return (history ?? []).map(entry => ids.includes(entry.id) && !entry.read ? { ...entry, read: true } : entry)
}
