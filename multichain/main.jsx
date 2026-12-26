import {bridgeAppearance} from '../src/bridge-theme.ts'
import './theme.css'
import {Component,useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {LiFiWidget,widgetEvents} from '@lifi/widget'
import {EthereumProvider} from '@lifi/widget-provider-ethereum'
import {SolanaProvider} from '@lifi/widget-provider-solana'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {origins,config,vaultDestination,positionBridge} from './routes.mjs'

const client = new QueryClient()
const position=positionBridge(new URLSearchParams(location.search).get('position'))
const bridge = {
  ...(position??config),
  providers:[EthereumProvider(),SolanaProvider()],
  appearance:bridgeAppearance,
  theme:{
    colorSchemes:{
      dark:{palette:{primary:{main:'#ffffff',contrastText:'#060711'},background:{default:'#0a0d1c',paper:'#161c32'},text:{primary:'#ffffff',secondary:'#c4cadb'}}},
      light:{palette:{primary:{main:'#000000',contrastText:'#ffffff'},background:{default:'#ffffff',paper:'#f6f6f6'},text:{primary:'#000000',secondary:'#535353'}}},
    },
    shape:{borderRadius:14},
    container:{width:'100%',minWidth:0,maxWidth:450,border:'1px solid var(--route-border)',borderRadius:20,boxShadow:'var(--route-shadow)'},
    typography:{fontFamily:'Inter Tight Variable,Arial,sans-serif'},
  },
}
class Boundary extends Component {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  render(){return this.state.failed ? <p role="alert">Route unavailable. Check wallet activity before retrying. <a href="/multichain/">Reload</a></p> : this.props.children}
}
function PublicRoutes(){
  const [vault,setVault]=useState(null)
  useEffect(()=>{
    const reset=()=>setVault(null)
    const complete=route=>!position&&setVault(vaultDestination(route))
    widgetEvents.on('routeExecutionStarted',reset)
    widgetEvents.on('routeExecutionCompleted',complete)
    return ()=>{
      widgetEvents.off('routeExecutionStarted',reset)
      widgetEvents.off('routeExecutionCompleted',complete)
    }
  },[])
  return <main>
    <article>
      <h1>Public Bridge</h1>
      {position?<><p>{position.fromChain===999?'HyperEVM → Elysium':'Elysium → HyperEVM'} · HYPE or USDC</p>
      <p>Use the same separate account on both sides. This bridge is public. Keep HYPE for gas. Do not proceed if the route or destination is wrong.</p>
      <a href="https://elysium.kinetiq.xyz/bridge/" rel="noreferrer" target="_blank">Official bridge options ↗</a></>:<><p>Receive HYPE or USDCe on Elysium from {origins.length} networks.</p>
      <details><summary>Source networks</summary><ul>{origins.map(([id,name])=><li key={id}>{name}</li>)}</ul></details></>}
      <p className="note">Review the recipient, fees and minimum received before signing with LI.FI. Routes depend on the token and amount.</p>
      <p className="note">Transfers are public. The Vault lists USDCe as USDC. Depositing there is a separate step and requires HYPE for gas.</p>
    </article>
    <section aria-label="Public bridge transfer">
      {vault && <aside role="status">LI.FI reports completion. Check your destination wallet balance before making a separate deposit. <a href={vault}>Review Vault deposit ↗</a></aside>}
      <Boundary><QueryClientProvider client={client}><LiFiWidget integrator="veylora" config={bridge}/></QueryClientProvider></Boundary>
    </section>
  </main>
}
createRoot(document.querySelector('#app')).render(<PublicRoutes/>)
