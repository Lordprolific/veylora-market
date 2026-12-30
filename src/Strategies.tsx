import BasketWallet from './BasketWallet'
import {config,type Provider} from './lib/basket-wallet'
import { sandbox } from "./lib/basket-execution"
import BasketRun from "./BasketRun"
import { useState } from 'react'
import { ArrowUpRight, Landmark, Sprout, Waves, Wallet, ShieldCheck } from 'lucide-react'
import { allocate, cash, parseCash } from './lib/strategies'
import './strategies.css'

const legs = [
  { label: 'USDC lending', icon: Landmark, note: 'Morpho · HyperEVM', route: '/usdc/vault#vault-lend' },
  { label: 'kHYPE exposure', icon: Sprout, note: 'Buy liquid-staked HYPE · HyperSwap', route: '/vault#vault-stake' },
  { label: 'HYPE / USDC liquidity', icon: Waves, note: 'HyperSwap V3 · full range · 0.3%' },
  { label: 'USDC reserve', icon: Wallet, note: 'Unallocated cash' }
]
const presets = [
  {name:'Balanced', weights:['40','30','20','10']},
  {name:'Cash first', weights:['25','15','0','60']},
  {name:'All cash', weights:['0','0','0','100']}
]
const colours = ['#56759c','#8baec1','#b5c8d8','#ccd2d7']

export default function Strategies({provider,owner}:{provider?:Provider,owner?:string|null}={}) {
  const [treasury, setTreasury] = useState(false)
  const [budget, setBudget] = useState('1000')
  const [payroll, setPayroll] = useState('0')
  const [buffer, setBuffer] = useState('0')
  const [weights, setWeights] = useState(presets[0].weights)
  const [review, setReview] = useState(false)
  const [current, setCurrent] = useState(['','','',''])
  const [compare, setCompare] = useState(false)
  let plan: ReturnType<typeof allocate> | undefined
  let error = ''
  try {
    plan = allocate(budget,weights,treasury?payroll:'0',treasury?buffer:'0')
  } catch (e) { error = (e as Error).message }
  const field = (label:string, value:string, change:(text:string)=>void) =>
    <label>{label}<input inputMode="decimal" value={value} onChange={e=>change(e.target.value)} /></label>
  return <section className="vy-dash-panel vs-plan" aria-label="Strategy builder">
    <div className="vs-buttons">{['Smart Baskets','Smart Treasury'].map((name,i)=>
      <button key={name} aria-pressed={treasury===!!i} onClick={()=>{setTreasury(!!i);setReview(false)}}>{name}</button>)}</div>
    <p>Build a USDC basket. {sandbox?'Test it against live HyperEVM markets without spending funds.':'Review the allocation before approving any transaction.'}</p>
    {!review && <>
      <div className="vs-fields">
        {field('Total budget (USDC)',budget,setBudget)}
        {treasury && <>{field('Upcoming payroll (USDC)',payroll,setPayroll)}{field('Operating cash (USDC)',buffer,setBuffer)}</>}
      </div>
      {treasury && <p>Set aside payroll and operating cash first. The percentages below apply to the remainder. This does not lock or schedule funds.</p>}
      <div className="vs-buttons">{presets.map(p=><button key={p.name} aria-pressed={p.weights.every((w,i)=>weights[i]===w)}
        onClick={()=>setWeights(p.weights)}>{p.name}</button>)}</div>
    </>}
    <div aria-live="polite">
      {plan ? <>
        <div className="vs-summary"><div>Budget after set-asides<strong>{cash(plan.free)} USDC</strong></div>
          <div>Stays in cash<strong>{cash(plan.held)} USDC</strong></div></div>
        <div className="vs-bar" aria-hidden="true">{plan.amounts.map((a,i)=>
          <span key={i} style={{width:Number(a*100000n/plan!.total)/1000+'%',background:colours[i]}}/>)}</div>
        <p>Cash is kept outside the active positions.
          {treasury && ' Payroll and operating cash account for '+cash(plan.floor)+' USDC of the reserve.'}</p>
      </> : <p role="alert">{error}</p>}
    </div>
    {legs.map(({label,icon:Icon,note,route},i)=><div className="vs-row" key={label}>
      <div className="vs-leg"><Icon size={19} style={{color:colours[i]}}/><div><b>{label}</b><small>{note}</small></div></div>
      {!review && <label className="vs-weight"><input aria-label={label+' percent'} value={weights[i]} inputMode="numeric"
        onChange={e=>setWeights(weights.map((w,j)=>i===j?e.target.value:w))}/> %</label>}
      <strong>{plan?cash(plan.amounts[i])+' USDC':'—'}</strong>
      {review && !config && !sandbox && route && plan && plan.amounts[i]>0n && <a href={route} target="_blank" rel="noopener noreferrer">Open {i?'staking':'lending'} <ArrowUpRight size={15}/></a>}
    </div>)}
    {plan && !(plan.amounts[0]+plan.amounts[1]+plan.amounts[2]) && <p>The full budget remains in cash.</p>}
    {review && plan && <>
      {sandbox && plan.total>plan.held && <BasketRun amounts={plan.amounts}/> }
      {!config && !sandbox && <p><ShieldCheck size={17}/> Review each position in a new tab. These are budget targets, not orders. Enter the amount yourself and approve each transaction separately. HyperEVM positions are public.</p>}
      {!config && !sandbox && plan.amounts[1]>0n && <p>Staking requires HYPE, not USDC. Confirm the conversion and leave room for fees before staking. <a href="/usdc/vault#vault-swap" target="_blank" rel="noopener noreferrer">Review a swap ↗</a></p>}
      {treasury && parseCash(payroll)>0n && <p><a href="/usdc/vault#vault-payroll" target="_blank" rel="noopener noreferrer">Open payroll ↗</a> · {cash(parseCash(payroll))} USDC planned</p>}
      <button aria-expanded={compare} onClick={()=>setCompare(!compare)}>{compare?'Hide comparison':'Compare current holdings'}</button>
      {compare && <><p>Enter your current values in USDC. Differences show target minus current value, including the planned liquidity share. No automatic trades.</p>
        {legs.map(({label},i)=>{
          let delta='—'
          try { const d=plan.amounts[i]-parseCash(current[i]);delta=(d>0n?'+':'')+cash(d)+' USDC' } catch { if(current[i])delta='Invalid value' }
          return <div className="vs-row" key={label}>{field(label+' value',current[i],v=>setCurrent(current.map((x,k)=>k===i?v:x)))}<strong>{delta}</strong></div>
        })}</>}
    </>}
    <button className="vs-primary" disabled={!plan} onClick={()=>setReview(!review)}>{review?'Edit plan':'Review allocation'}</button>
    {config&&<BasketWallet key={owner??'none'} owner={owner} provider={provider} amounts={review?plan?.amounts:undefined}/>}
  </section>
}
