export function isVerifiedLaunch(data) {
  const raw = /^(?:0|[1-9][0-9]{0,77})$/
  if (!data || data.chainId !== 99901 ||
    !/^0x[0-9a-f]{40}$/i.test(data.token) || /^0x0{40}$/i.test(data.token) ||
    !/^0x[0-9a-f]{64}$/i.test(data.transaction) ||
    !/^0x[0-9a-f]{64}$/i.test(data.poolId) ||
    ![data.initialSupplyRaw, data.totalSupplyRaw, data.burnedSupplyRaw].every(v => typeof v === 'string' && raw.test(v)) ||
    !/^[1-9][0-9]{0,19}$/.test(data.block) ||
    !Number.isInteger(data.decimals) || data.decimals < 0 || data.decimals > 255) return false
  const initial = BigInt(data.initialSupplyRaw)
  const total = BigInt(data.totalSupplyRaw)
  if (initial >= 2n ** 256n || initial !== 1_000_000_000n * 10n ** BigInt(data.decimals) ||
    total === 0n || total + BigInt(data.burnedSupplyRaw) !== initial) return false
  if (typeof data.market !== 'string') return false
  return !data.market || data.market.toLowerCase() ===
    'https://montramarkets.xyz/token/' + data.token.toLowerCase()
}

// Lossless formatting for verified base-unit strings, including sub-token burns.
export function formatSupply(raw, decimals) {
  const digits = raw.padStart(decimals + 1, '0')
  const rest = decimals ? digits.slice(-decimals).replace(/0+$/, '') : ''
  const whole = decimals ? digits.slice(0, -decimals) : digits
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (rest ? '.' + rest : '')
}
