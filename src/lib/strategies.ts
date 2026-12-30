// USDC base units throughout. Keep drafts separate from signing and agent permissions.
const scale = 1_000_000n
export function parseCash(text: string) {
  if (typeof text !== 'string' || !/^\d{1,12}(\.\d{1,6})?$/.test(text)) throw Error('Enter a non-negative USDC amount with up to six decimal places.')
  const [whole, fraction = ''] = text.split('.')
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0'))
}

export function cash(value: bigint) {
  const n = value < 0n ? -value : value
  const fraction = (n % scale).toString().padStart(6,'0').replace(/0+$/, '')
  return (value < 0n ? '−' : '') + (n / scale).toLocaleString('en-US') + (fraction ? '.' + fraction : '')
}

export function allocate(budget: string, weights: string[], payroll = '0', buffer = '0') {
  const total = parseCash(budget)
  const floor = parseCash(payroll) + parseCash(buffer)
  if (!total) throw Error('Enter a budget above zero.')
  if (floor > total) throw Error('Payroll and operating cash exceed the budget by ' + cash(floor-total) + ' USDC.')
  if (weights.length !== 4 || !Array.from(weights).every(w => typeof w === 'string' && /^\d{1,3}$/.test(w) && Number(w) <= 100))
    throw Error('Use whole percentages from 0 to 100.')
  const sum = weights.reduce((n,w) => n + Number(w), 0)
  if (sum !== 100) throw Error('Allocation is ' + sum + '%. Adjust it to 100% to continue.')
  const free = total - floor
  const amounts = weights.map(w => free * BigInt(w) / 100n)
  // Keep sub-unit division remainders in cash. Never round a deployment up.
  amounts[3] = total - amounts[0] - amounts[1] - amounts[2]
  return { total, floor, free, amounts, held: amounts[2] + amounts[3] }
}
