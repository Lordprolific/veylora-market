export const stages = ['swap', 'stake', 'lend', 'borrow'] as const
export type Stage = typeof stages[number]
export type Planner = Exclude<Stage, 'swap'>
export type Scenario = { amount:string; debt:string; days:number; reverse:boolean; kin?:boolean }
export type Scenarios = Partial<Record<Planner,Scenario>>

// Only deployed, validated production builds use this default. An explicit override wins.
export const productionSeries='swap,stake,lend,borrow'
// Set VITE_VAULT_SERIES on each environment, e.g. swap,stake. Empty disables all.
export function released(key:string, preview:boolean, list?:string) {
  if (!stages.some(k=>k===key)) return true
  return list===undefined ? preview : list.split(',').some(item=>item.trim()===key)
}
