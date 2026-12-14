import { readFailure } from './public-rpc.ts'

// The transport retries individual reads. Do not replay a whole multi-step action.
export async function vaultRead<T>(stage: 'network' | 'balance' | 'fee' | 'pool history', read: () => Promise<T>): Promise<T> {
  try { return await read() }
  catch (error) {
    const failure = readFailure(error)
    if (!failure && !(error instanceof Error && error.name === 'TreeSyncError')) throw error
    const reason = failure === 'busy' ? 'Elysium is busy.' : 'Elysium could not complete the request.'
    throw new Error(`Vault ${stage} check failed. ${reason} Wait a moment, then refresh the Vault. Keep your browser data.`)
  }
}
