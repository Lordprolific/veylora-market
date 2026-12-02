const requestBuckets = new Map<string, { startedAt: number; count: number }>()

/** Best-effort per-instance throttle; deploy a durable edge/API rate limit before public beta. */
export function allowRequest(key: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now()
  const current = requestBuckets.get(key)
  if (!current || now - current.startedAt >= windowMs) {
    requestBuckets.set(key, { startedAt: now, count: 1 })
    if (requestBuckets.size > 1000) {
      for (const [bucketKey, bucket] of requestBuckets) if (now - bucket.startedAt >= windowMs) requestBuckets.delete(bucketKey)
    }
    return true
  }
  if (current.count >= limit) return false
  current.count += 1
  return true
}

export function clientKey(headers?: Record<string, string | string[] | undefined>): string {
  const forwarded = headers?.['x-forwarded-for']
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded
  return (value?.split(',')[0]?.trim() || 'unknown').slice(0, 80)
}
