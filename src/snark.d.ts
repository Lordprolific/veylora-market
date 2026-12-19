declare module 'snarkjs' {
  export const groth16:{
    fullProve(input:unknown,wasm:Uint8Array,key:Uint8Array):Promise<{proof:unknown;publicSignals:string[]}>
    verify(key:unknown,inputs:string[],proof:unknown):Promise<boolean>
  }
}
