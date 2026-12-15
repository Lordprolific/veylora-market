import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const bundle = await build({metafile:true,entryNames:"[name]-[hash]",external:['/vey-aurora.svg'],entryPoints:['multichain/main.jsx'],outdir:'dist/multichain',bundle:true,format:'esm',splitting:true,jsx:'automatic',target:'es2022',minify:true,define:{'process.env.NODE_ENV':'"production"'},loader:{'.svg':'dataurl','.woff2':'file'}})
const entry=Object.entries(bundle.metafile.outputs).find(([,meta])=>meta.entryPoint==='multichain/main.jsx')?.[0]
if (!entry) throw Error('Missing bridge entry')
const css=bundle.metafile.outputs[entry].cssBundle
if(!css) throw Error('Missing bridge stylesheet')
writeFileSync('dist/multichain/index.html',readFileSync('multichain/index.html','utf8').replace('./main.js',entry.slice(4)).replace('./main.css',css.slice(4)))
