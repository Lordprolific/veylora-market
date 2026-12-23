export const terms = [
  [6, '6 months', 125], [12, '1 year', 200], [24, '2 years', 350], [36, '3 years', 500],
] as const
export function canonicalName(input: string) {
  const raw = input.trim().replace(/^@/, '')
  return /^[a-zA-Z0-9]{1,32}$/.test(raw) ? raw.toLowerCase() : ''
}
export function feeCents(name: string, months: number) {
  const term = terms.find(([duration]) => duration === months)
  if (!term || !name || canonicalName(name) !== name) throw Error('Invalid username or term.')
  const annual = [0, 10000, 5000, 1500, 500][name.length] ?? 200
  return Math.round(annual * term[2] / 200)
}

export function leaseStatus(owner:string, expiry:bigint, timestamp:bigint, account:string|null): 'available' | 'owned' | 'taken' {
  if (expiry <= timestamp) return 'available'
  return account?.toLowerCase() === owner.toLowerCase() ? 'owned' : 'taken'
}
