import { isVerifiedLaunch } from '../../token/release-state.mjs'

const schedule = [
  { name: 'Mainnet', short: 'Mainnet', venue: 'Elysium', iso: '2026-12-14T10:00:00Z', schedule: '10:00 UTC' },
  { name: 'Token launch', short: 'Token', venue: 'Montra', iso: '2026-12-14T12:00:00Z', schedule: '12:00 UTC' },
] as const

export const launchMilestones = schedule.map(event => ({ ...event, at: Date.parse(event.iso) }))

export function formatLaunchCountdown(at: number, now: number) {
  const seconds = Math.max(0, Math.ceil((at - now) / 1000))
  const days = Math.floor(seconds / 86_400)
  const pad = (value: number) => String(value).padStart(2, '0')
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(':')
  return days ? `${days}d ${clock}` : clock
}

export function isMainnetLaunchLive(now: number, status: unknown) {
  if (now < launchMilestones[0].at || !status || typeof status !== 'object') return false
  const release = status as { mainnet?: unknown; chainId?: unknown }
  return release.mainnet === 'live' && release.chainId === 99901
}

export function isTokenLaunchLive(now: number, status: unknown) {
  return now >= launchMilestones[1].at && isVerifiedLaunch(status)
}
