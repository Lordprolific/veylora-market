const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export type OwnerIdentity = { id: string; is_anonymous?: boolean; email_confirmed_at?: string }
export type OwnerClaims = { sub?: unknown; aal?: unknown; exp?: unknown }

export function configuredOwner(value: string | undefined): string | null {
  return typeof value === 'string' && uuid.test(value) ? value.toLowerCase() : null
}

export type OwnerDecision = 'denied' | 'mfa' | 'allowed'
export function ownerAccess(owner: string | null, user: OwnerIdentity, claims?: OwnerClaims, now = Date.now()): OwnerDecision {
  if (!owner || user.id.toLowerCase() !== owner || user.is_anonymous || !user.email_confirmed_at) return 'denied'
  if (!claims) return 'mfa'
  if (claims.sub !== user.id || typeof claims.exp !== 'number' || !Number.isSafeInteger(claims.exp) || claims.exp * 1000 <= now) return 'denied'
  return claims.aal === 'aal2' ? 'allowed' : claims.aal === 'aal1' ? 'mfa' : 'denied'
}
