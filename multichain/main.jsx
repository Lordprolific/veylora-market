import {Component,useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {LiFiWidget,widgetEvents} from '@lifi/widget'
import {EthereumProvider} from '@lifi/widget-provider-ethereum'
import {SolanaProvider} from '@lifi/widget-provider-solana'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {origins,config,vaultDestination} from './routes.mjs'

const client = new QueryClient()
const bridge = {
  ...config,
  providers:[EthereumProvider(),SolanaProvider()],
  appearance:'dark',
  theme:{
    colorSchemes:{dark:{palette:{primary:{main:'#f5f5f5',contrastText:'#101010'},background:{default:'#111113',paper:'#1c1c20'}}}},
    shape:{borderRadius:14},
    container:{width:'100%',maxWidth:450,border:'1px solid #ffffff24',borderRadius:22},
    typography:{fontFamily:'inherit'},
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
    const complete=route=>setVault(vaultDestination(route))
    widgetEvents.on('routeExecutionStarted',reset)
    widgetEvents.on('routeExecutionCompleted',complete)
    return ()=>{
      widgetEvents.off('routeExecutionStarted',reset)
      widgetEvents.off('routeExecutionCompleted',complete)
    }
  },[])
  return <main>
    <article>
      <small>ELYSIUM MAINNET</small>
      <h1>Public Bridge</h1>
      <p>Bring funds from {origins.length} networks into your Elysium wallet. Select a source token and receive HYPE or USDCe.</p>
      <details><summary>Source networks</summary><ul>{origins.map(([id,name])=><li key={id}>{name}</li>)}</ul></details>
      <p className="note">LI.FI provides routes and wallet execution. Check the Elysium recipient, fees and minimum received before signing. Availability varies by token and amount.</p>
      <p className="note">The transfer and wallet credit are public. A separate Vault deposit requires HYPE for gas. USDCe is the asset labelled USDC in the Vault.</p>
    </article>
    <section aria-label="Public bridge transfer">
      {vault && <aside role="status">LI.FI reports completion. Check your destination wallet balance before making a separate deposit. <a href={vault}>Review Vault deposit ↗</a></aside>}
      <Boundary><QueryClientProvider client={client}><LiFiWidget integrator="veylora" config={bridge}/></QueryClientProvider></Boundary>
    </section>
  </main>
}
createRoot(document.querySelector('#app')).render(<PublicRoutes/>)
