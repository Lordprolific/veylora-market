export type DealCategory = 'otc' | 'dao-procurement' | 'web3-services'
export const categoryLabels: Record<DealCategory, string> = {
  otc: 'OTC', 'dao-procurement': 'DAO procurement', 'web3-services': 'Web3 services',
}

export type Market = {
  id: string; title: string; description: string; quantity: string; currency: string;
  closesAt: string; owner: string; demo: boolean; status: string; bids: number;
  category: DealCategory; createdAt?: string;
}
export type QuoteTerms =
  | { kind: 'otc'; side: 'buy' | 'sell'; asset: 'HYPE'; size: string; quoteAsset: string; notes: string }
  | { kind: 'brief'; deliverables: string; criteria: string; notes: string }

const prefix = 'VEYLORA_RFQ_V1\n'
const amount = /^(?:0|[1-9]\d{0,13})(?:\.\d{1,8})?$/
const symbol = /^[A-Z0-9][A-Z0-9._-]{1,11}$/
const validSize = (size: string) => amount.test(size) && /[1-9]/.test(size)

export function readQuoteTerms(row: Market): QuoteTerms | null {
  if (!row.description.startsWith(prefix)) {
    if (row.category !== 'otc') return null
    const match = /^(Buy|Sell) ((?:0|[1-9]\d{0,13})(?:\.\d{1,8})?) HYPE for ([A-Z0-9][A-Z0-9._-]{1,11})$/.exec(row.title)
    if (!match || !validSize(match[2]) || row.quantity !== match[2] + ' HYPE' || match[3] === 'HYPE') return null
    // Read older request headings with a full stop as well as current headings.
    const [heading, ...details] = row.description.split('\n\n')
    const notes = heading === row.title || heading === row.title + '.' ? details.join('\n\n') : row.description
    return { kind: 'otc', side: match[1] === 'Buy' ? 'buy' : 'sell', asset: 'HYPE', size: match[2], quoteAsset: match[3], notes }
  }
  try {
    const data = JSON.parse(row.description.slice(prefix.length))
    if (typeof data?.notes !== 'string' || data.notes.length > 1200) return null
    if (row.category === 'otc' && data.kind === 'otc' && ['buy', 'sell'].includes(data.side) &&
      data.asset === 'HYPE' && typeof data.size === 'string' && validSize(data.size) &&
      typeof data.quoteAsset === 'string' && symbol.test(data.quoteAsset) && data.quoteAsset !== 'HYPE' &&
      row.quantity === data.size + ' HYPE') {
      return { kind: 'otc', side: data.side, asset: 'HYPE', size: data.size, quoteAsset: data.quoteAsset, notes: data.notes }
    }
    if (row.category !== 'otc' && data.kind === 'brief' && typeof data.deliverables === 'string' && data.deliverables.length <= 540 &&
      typeof data.criteria === 'string' && data.criteria.length <= 540) {
      return { kind: 'brief', deliverables: data.deliverables, criteria: data.criteria, notes: data.notes }
    }
  } catch { /* records from older releases use unstructured descriptions */ }
  return null
}

export function parseQuoteDraft(form: FormData) {
  const field = (key: string) => String(form.get(key) ?? '').trim()
  const category = field('category') as DealCategory
  const notes = field('notes')
  const closesAt = new Date(field('deadline'))
  if (!Object.prototype.hasOwnProperty.call(categoryLabels, category) ||
      !Number.isFinite(+closesAt) || +closesAt <= Date.now() || notes.length > 1200) {
    throw new Error('Choose a supported category and a future closing time.')
  }
  let terms: QuoteTerms
  let title: string
  let quantity: string
  if (category === 'otc') {
    const side = field('side'), size = field('size'), quoteAsset = field('quoteAsset').toUpperCase()
    if ((side !== 'buy' && side !== 'sell') || !validSize(size) || !symbol.test(quoteAsset) || quoteAsset === 'HYPE') {
      throw new Error('Enter a buy or sell direction, a positive HYPE size and a different quote asset.')
    }
    terms = { kind: 'otc', side, size, quoteAsset, asset: 'HYPE', notes }
    quantity = size + ' HYPE'
    title = (side === 'buy' ? 'Buy ' : 'Sell ') + quantity + ' for ' + quoteAsset
  } else {
    title = field('title')
    quantity = field('scope')
    const deliverables = field('deliverables'), criteria = field('criteria')
    if (title.length < 5 || title.length > 96 || !quantity || quantity.length > 96 ||
        deliverables.length < 10 || deliverables.length > 540 || criteria.length < 5 || criteria.length > 540) {
      throw new Error('Add a title, short scope, deliverables and evaluation criteria.')
    }
    terms = { kind: 'brief', deliverables, criteria, notes }
  }
  // Keep public descriptions readable on older deployments and other readers.
  // The title and quantity carry the exact OTC side, size and pair.
  const description = (terms.kind === 'otc'
    ? [title, terms.notes]
    : ['Deliverables:\n' + terms.deliverables, 'Evaluation criteria:\n' + terms.criteria, terms.notes && 'Notes:\n' + terms.notes]
  ).filter(Boolean).join('\n\n')
  if (description.length > 3000) throw new Error('Shorten the notes, deliverables or criteria before publishing.')
  return { title, description, quantity, category, closesAt: closesAt.toISOString() }
}

export function requestState(market: Market, now: number) {
  switch (market.status.toLowerCase()) {
    case 'open': return Date.parse(market.closesAt) > now ? 'Open' : 'Expired'
    case 'awarded': return 'Quote accepted'
    case 'settlement_submitted': return 'Payment submitted'
    case 'settlement_confirmed': return 'Payment confirmed'
    case 'completed': return 'Completed'
    case 'cancelled':
    case 'canceled': return 'Cancelled'
    case 'closed': return 'Closed'
    default: return 'Unavailable'
  }
}
