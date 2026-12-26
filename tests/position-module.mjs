// Test the same .js specifiers used by compiled server functions, directly from TS source.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
const bundle=await build({entryPoints:['src/lib/position-engine.ts'],bundle:true,external:['viem'],platform:'node',format:'cjs',write:false})
const entry={exports:{}}
Function('module','exports','require',bundle.outputFiles[0].text)(entry,entry.exports,createRequire(import.meta.url))
export default entry.exports
