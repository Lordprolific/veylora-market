import { released, productionSeries } from './vault-series'
import { Sprout, Landmark, Scale, ArrowLeftRight, Users, BadgeCheck, ArrowDownToLine, ArrowUpRight, FileText, Gift, LockKeyhole, QrCode } from 'lucide-react'

const actions = [
  { key: 'pay', label: 'Pay privately', title: 'Pay privately', icon: ArrowUpRight },
  { key: 'receive', label: 'Receive', title: 'Receive a private payment', icon: QrCode },
  { key: 'swap', label: 'Private swap', title: 'Private swap', icon: ArrowLeftRight },
  { key: 'stake', label: 'Liquid staking', title: 'Liquid staking', icon: Sprout },
  { key: 'lend', label: 'Lending', title: 'USDC lending', icon: Landmark },
  { key: 'borrow', label: 'Borrowing', title: 'Borrowing power', icon: Scale },
  { key: 'invoice', label: 'Invoice', title: 'Create an invoice', icon: FileText },
  { key: 'giveaway', label: 'Giveaway', title: 'Create a private giveaway', icon: Gift },
  { key: 'payroll', label: 'Payroll', title: 'Private payroll', icon: Users },
  { key: 'funds', label: 'Proof of funds', title: 'Proof of funds', icon: BadgeCheck },
  { key: 'deposit', label: 'Add HYPE', title: 'Add HYPE', icon: LockKeyhole },
  { key: 'withdraw', label: 'Withdraw', title: 'Withdraw HYPE', icon: ArrowDownToLine },
] as const
const preview=import.meta.env?.VITE_SUPABASE_URL==='https://qslnhdirvwkeqwztptmp.supabase.co'
const production=import.meta.env?.VITE_SUPABASE_URL==='https://astlmmgjanedcixwsoqs.supabase.co'
const series=import.meta.env?.VITE_VAULT_SERIES??(production?productionSeries:undefined)
export const vaultActions: ReadonlyArray<Omit<typeof actions[number],'label'> & {label:string}>=actions.filter(item=>released(item.key,preview,series))
export type VaultView = typeof vaultActions[number]['key']
export const vaultViewHash = (view: VaultView) => '#vault-' + view
export const vaultViewFromHash = (hash: string) => vaultActions.find(item => vaultViewHash(item.key) === hash)?.key
