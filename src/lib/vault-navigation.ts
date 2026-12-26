import { ArrowLeftRight, Users, BadgeCheck, ArrowDownToLine, ArrowUpRight, FileText, Gift, LockKeyhole, QrCode } from 'lucide-react'

export const vaultActions = [
  { key: 'pay', label: 'Pay privately', title: 'Pay privately', icon: ArrowUpRight },
  { key: 'receive', label: 'Receive', title: 'Receive a private payment', icon: QrCode },
  { key: 'swap', label: 'Private swap', title: 'Private swap', icon: ArrowLeftRight },
  { key: 'invoice', label: 'Invoice', title: 'Create an invoice', icon: FileText },
  { key: 'giveaway', label: 'Giveaway', title: 'Create a private giveaway', icon: Gift },
  { key: 'payroll', label: 'Payroll', title: 'Private payroll', icon: Users },
  { key: 'funds', label: 'Proof of funds', title: 'Proof of funds', icon: BadgeCheck },
  { key: 'deposit', label: 'Add HYPE', title: 'Add HYPE', icon: LockKeyhole },
  { key: 'withdraw', label: 'Withdraw', title: 'Withdraw HYPE', icon: ArrowDownToLine },
] as const
export type VaultView = typeof vaultActions[number]['key']
export const vaultViewHash = (view: VaultView) => '#vault-' + view
export const vaultViewFromHash = (hash: string) => vaultActions.find(item => vaultViewHash(item.key) === hash)?.key
