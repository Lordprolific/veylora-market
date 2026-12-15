import {build} from 'esbuild'
import {readFileSync as read,writeFileSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {PQ_ARTIFACTS,CIRCUIT_SHA256} from '@gloamtrade/sdk'
import {join,dirname} from 'node:path'
const target = process.argv[3] ?? 'dist/bridge-proof/index.html'
const pins = [PQ_ARTIFACTS.prover, PQ_ARTIFACTS.blob.shield, {file:'shield.wasm',sha256:CIRCUIT_SHA256.wasm.shield}]
const artifacts = Object.fromEntries(pins.map(({file,sha256})=>{
  const bytes = process.argv[2] ? read(join(process.argv[2],file)) : gunzipSync(read(join('bridge-proof/circuits',file+'.gz')))
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error('Invalid circuit: '+file)
  return [file,bytes.toString('base64')]
}))
mkdirSync(dirname(target),{recursive:true})
const {outputFiles}=await build({stdin:{contents:"import {Buffer} from 'buffer';globalThis.Buffer=Buffer;globalThis.process={env:{},browser:true};import('./bridge-proof/lab.ts')",resolveDir:process.cwd()},bundle:true,format:'iife',minify:true,write:false,alias:{buffer:'buffer/',assert:'assert/',events:'events/'}})
const license=read('node_modules/@gloamtrade/sdk/LICENSE','utf8')
const js='/*'+license+'*/'+'const artifacts='+JSON.stringify(artifacts)+';'+outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script')
const font=read('node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2').toString('base64')
const atmosphere=read('src/neon-atmosphere.css','utf8').match(/:root\[data-theme=dark\] \.vey-home \{[^}]*(background:[^}]+)\}/)?.[1]
if (!atmosphere || atmosphere.includes('url(')) throw Error('Missing offline gradient')
writeFileSync(target,read('bridge-proof/index.html','utf8').replace('/*font*/',font).replace('/*atmosphere*/',atmosphere).replace('<!--logo-->',read('public/veylora-mark.svg','utf8')).replace('/*bundle*/',()=>js))
