export const requestSizeCap: number
export class PreviewRelayError extends Error { status:number }
export function previewAccess(auth:unknown,hash:unknown):boolean
export function parsePermit(raw:unknown,now?:number): {digest:string;nonce:number;gas:bigint;gasPrice:bigint;maxFee:bigint}|null
export function decodeRelayCall(body:unknown): {data:`0x${string}`;digest:string;functionName:string;args:readonly unknown[]}
export function submitApprovedPreviewCall(input:{client:unknown;account:unknown;pool:string;call:ReturnType<typeof decodeRelayCall>;permit:ReturnType<typeof parsePermit>}):Promise<{hash:string;state:string;block?:string;operation?:string}>
