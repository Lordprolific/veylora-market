import {useEffect,useRef,useState} from 'react'
import {formatUnits} from 'viem'
import {cash,parseCash} from './lib/strategies'
import {execute} from './lib/basket-execution'

type Receipt=Awaited<ReturnType<typeof execute>>
export default function BasketRun({amounts}:{amounts:bigint[]}){
  const [auto,toggle]=useState(true)
  const [drift,threshold]=useState(500)
  const [extra,inflow]=useState('200')
  const [busy,working]=useState(false)
  const [error,fail]=useState('')
  const [result,show]=useState<Receipt>()
  const pending=useRef<AbortController|null>(null)
  useEffect(()=>()=>{pending.current?.abort();pending.current=null},[])
  const deployed=amounts[0]+amounts[1]+amounts[2]
  let bonus:bigint | undefined
  try {bonus=auto?parseCash(extra):0n} catch { /* invalid input prevents execution */ }
  const warning=bonus===undefined?'Enter a valid test inflow.':deployed+bonus>10_000_000_000n?'The active preview plus test inflow is capped at 10,000 USDC.':''
  const active=amounts.slice(0,3)
  const extraCash=bonus??0n
  const total=deployed+extraCash
  const wouldMove=active.some(n=>n*extraCash*10000n>=BigInt(drift)*deployed*total)
  const modeled=active.map(n=>wouldMove?n*total/deployed:n)
  const idle=total-modeled.reduce((s,n)=>s+n,0n)
  function reset(){show(undefined);fail('')}
  async function run(){
    if(pending.current||warning||bonus===undefined)return
    const ctrl=new AbortController()
    pending.current=ctrl
    const timer=setTimeout(()=>ctrl.abort(),45000)
    reset();working(true)
    try {
      const receipt=await execute(amounts,drift,bonus,ctrl.signal)
      if(pending.current===ctrl)show(receipt)
    } catch {
      if(pending.current===ctrl)fail('Live contract simulation unavailable. No funds moved.')
    } finally {
      clearTimeout(timer)
      if(pending.current===ctrl){pending.current=null;working(false)}
    }
  }
  return <div className="vs-run">
    <small>HYPEREVM · TEST FUNDS ONLY</small>
    <h2>Simulate basket</h2>
    <p>Test {cash(deployed)} USDC in one atomic run against live contracts. {cash(amounts[3])} USDC stays outside the basket. The preview uses temporary balances and discards all changes.</p>
    <label className="vs-toggle"><input type="checkbox" checked={auto} disabled={busy} onChange={e=>{toggle(e.target.checked);reset()}}/>Test automatic rebalancing</label>
    {auto && <>
      <div className="vs-buttons">{[200,500,1000].map(x=><button key={x} disabled={busy} aria-pressed={x===drift} onClick={()=>{threshold(x);reset()}}>{x/100}% drift</button>)}</div>
      <label>Additional test inflow (USDC)<input disabled={busy} inputMode="decimal" value={extra} onChange={e=>{inflow(e.target.value);reset()}}/></label>
      <p>After entry we add this test cash and simulate the next daily check. A leg must drift by at least {drift/100} percentage points of invested value. The contract then exits and rebuilds the positions at the original weights.</p>
    </>}
    <p>The public RPC receives allocation sizes and test settings. Use sample amounts. No wallet, signature or real deposit is required.</p>
    {warning&&<p role="alert">{warning}</p>}
    <button className="vs-primary" disabled={busy||!!warning} onClick={run}>{busy?'Running contracts…':result?'Run again':'Execute preview basket'}</button>
    {error&&<p role="alert">{error}</p>}
    {error&&!warning&&<section className="vs-receipt" role="status">
      <small>OFFLINE ESTIMATE · SIMULATED FUNDS</small>
      <h3>{!auto?'Initial allocation':wouldMove?'Would rebalance':'Below rebalance threshold'}</h3>
      <p>Based on target weights and an extra {cash(extraCash)} USDC. This calculation excludes live prices, fees and slippage. Contract execution and withdrawals are unverified.</p>
      <div className="vs-values"><b>Position</b><b>Entry</b><b>Model</b>
        {['Lending','kHYPE','Liquidity','Idle cash'].map((name,i)=><div key={name}><span>{name}</span><span>{cash(active[i]??0n)}</span><span>{cash(modeled[i]??idle)}</span></div>)}
      </div>
    </section>}
    {result&&<section className="vs-receipt" role="status">
      <small>SIMULATED · BLOCK {result.block}</small>
      <h3>{result.moved?'Automatically rebalanced':auto?'Basket executed · below threshold':'Basket executed'}</h3>
      <p>Estimated USDC values at this block. The exit check passed. No positions persist.</p>
      <div className="vs-values"><b>Position</b><b>Entry</b><b>After check</b>
        {['Lending','kHYPE','Liquidity','Idle cash'].map((name,i)=><div key={name}><span>{name}</span><span>{cash(result.initial[i])}</span><span>{cash(result.final[i])}</span></div>)}
      </div>
      <details><summary>Contract results</summary>
        <p>Additional test cash · {cash(result.inflow)} USDC</p>
        <p>Morpho shares (raw) · {String(result.shares)}</p>
        <p>Liquid staking tokens · {formatUnits(result.receipt,18)} kHYPE</p>
        <p>HyperSwap V3 liquidity units · {String(result.units)}</p>
      </details>
    </section>}
  </div>
}
