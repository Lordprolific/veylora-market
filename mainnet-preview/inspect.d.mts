export const ELYSIUM_MAINNET: Readonly<{chainId:number;rpc:string;sdk:string;proofSystem:string;vault:string;deployBlock:number}>
export function inspectElysium(options?:{fetcher?:typeof fetch;signal?:AbortSignal}):Promise<{chainId:number;block:bigint;upstreamCodePresent:true}>
