import PositionPanel from './PositionPanel'
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { VaultTools } from './Payroll'
import type { Planner, Scenario } from './lib/vault-series'
import { pair, chamber, morpho, readMarket, type Market } from './lib/vault-markets'
import { convert, projected, interest, limit, show, units, wad } from './lib/market-math'
import './vault-markets.css'

const empty:Scenario={amount:'',debt:'',days:30,reverse:false,kin:true}
const pct=(n:bigint)=>show(n,2)+'%'
const usd=(n:bigint)=>show(n,6)+' USDC'
function Row({label,value}:{label:string;value:string}){
  return <div className="vm-row"><span>{label}</span><b>{value}</b></div>
}
function Credit({data,amount,debt,days,lending}:{data:Extract<Market,{kind:'credit'}>;amount:bigint|null;debt:bigint|null;days:number;lending:boolean}){
  const {prices,ltv,threshold}=data
  const valid=prices&&prices[0]>0n&&prices[1]>0n
  const max=amount&&valid?limit(amount,prices[0],ltv):null
  const liq=amount&&valid?limit(amount,prices[1],threshold):null
  const estimate=(principal:bigint)=>data.kin?projected(principal,lending?data.lender:data.annual,days)
    :interest(principal,lending?data.supply:data.borrow,days)
  const due=debt?debt+estimate(debt):null
  return <>
    <div className="vm-card">
      <span>{lending?'Supply':'Borrow'} APR · current utilisation</span>
      <strong>{pct(lending?data.supply:data.borrow)}</strong>
      <Row label="Utilisation" value={pct(data.utilization)}/>
      <meter min={0} max={10000} value={Number(data.utilization)} aria-label="Utilisation"/>
      {lending?<><Row label="Total supplied" value={usd(data.deposits)}/><Row label={data.kin?'Unborrowed USDC':'USDC held'} value={usd(data.cash)}/></>:
        <><Row label={data.kin?'Unborrowed USDC':'Cash within cap'} value={usd(data.room)}/>{!data.kin&&<Row label="Max LTV" value={pct(ltv)}/>}<Row label="Liquidation threshold" value={pct(threshold)}/></>}
    </div>
    {lending?<>
      {amount&&<Row label={'Estimated interest · '+days+' days'} value={usd(estimate(amount))}/>}
      <p>Simple interest at current utilisation after protocol fees. Rates change as funds enter or leave. Withdrawals depend on liquidity.</p>
    </>:<>
      {valid?<> {data.kin?<Row label="Oracle price · 30m TWAP" value={'$'+show(prices[0])}/>:<><Row label="Borrow price · 11h floor"  value={'$'+show(prices[0])}/><Row label="Liquidation price · 1h median" value={'$'+show(prices[1])}/></>}
        {!data.kin&&max!==null&&<Row label="Collateral limit" value={usd(max)}/>}
        {liq!==null&&<Row label="Liquidation above" value={usd(liq)}/>}
        {max!==null&&liq!==null&&debt&&due&&<p role="status">{debt>max?'Above the collateral limit.':debt>data.room?'Insufficient cash or remaining cap.':due>=liq?'Projected debt reaches the current liquidation threshold.':'Within the displayed limits. Prices and rates can change.'}</p>}
      </>:<p role="status">Oracle prices unavailable or stale. Borrowing limits are hidden.</p>}
      {due&&<Row label={'Estimated debt · '+days+' days'} value={usd(due)}/>}
      <p>Assumes constant rates, no repayments and no existing debt. Falling collateral prices can cause liquidation.</p>
    </>}
    {data.room===0n&&<p role="status">No borrowing liquidity available.</p>}
    {data.kin?<p>Kinlend · kHYPE / USDC. Estimates use recorded market balances before pending interest. Check available liquidity before relying on a rate.</p>:<p>Medusa Fi · kHYPE / USDC. The provider reports unaudited contracts.</p>}
  </>
}
export default function VaultMarkets(props:{mode:Planner;tools:VaultTools|null}){
  const [compare,set]=useState(false)
  if(import.meta.env.VITE_SUPABASE_URL!=='https://qslnhdirvwkeqwztptmp.supabase.co')return <PlannerPanel {...props}/>
  return <>
    <div className="vm-options"><button aria-pressed={!compare} onClick={()=>set(false)}>Manage position</button>
      <button aria-pressed={compare} onClick={()=>set(true)}>Elysium estimates</button></div>
    {compare?<PlannerPanel {...props}/>:<PositionPanel {...props}/>}
  </>
}
function PlannerPanel({mode,tools}:{mode:Planner;tools:VaultTools|null}){
  const saved=tools?.snapshot.scenarios?.[mode]
  const [draft,set]=useState<Scenario>(saved??empty)
  const [market,update]=useState<Market>()
  const [error,fail]=useState('')
  const [revision,reload]=useState(0)
  const [now,clock]=useState(Date.now)
  useEffect(()=>{
    let active=true
    update(undefined);fail('')
    readMarket(mode,draft.kin).then(data=>{if(active){clock(Date.now());update(data)}}).catch(e=>{
      if(active)fail(e instanceof Error&&/^(Cannot verify|HYPE pair|Market ratios)/.test(e.message)?e.message:'Market read unavailable. Refresh to retry.')
    })
    const timer=setInterval(()=>clock(Date.now()),5000)
    return ()=>{active=false;clearInterval(timer)}
  },[revision,mode,draft.kin])
  const stake=mode==='stake', lend=mode==='lend'
  const input=stake&&!draft.reverse?'HYPE':lend?'USDC':'kHYPE'
  const output=draft.reverse?'HYPE':'kHYPE'
  const amount=units(draft.amount,lend?6:18),debt=units(draft.debt,6)
  const valid=amount&&(mode!=='borrow'||debt)
  const stale=market&&now-market.time>180000
  function save(value:Scenario|null){
    if(!tools)return
    tools.perform(async active=>{
      const scenarios=await tools.vault.saveScenario(mode,value)
      if(active()){tools.update({scenarios});if(!value)set(empty)}
    })
  }
  return <div className="hype-vault-form vm-market">
    <div className="vm-row"><span>ELYSIUM · READ ONLY</span>
      <button disabled={!market&&!error} onClick={()=>reload(n=>n+1)}><RefreshCw size={13}/> Refresh</button></div>
    <p>Plan privately in this browser. No funds move and no position opens.</p>
    {!stake&&<div className="vm-options">{[true,false].map(kin=><button key={String(kin)} aria-pressed={draft.kin===kin}
      onClick={()=>{if(kin!==draft.kin){update(undefined);fail('');set({...draft,kin})}}}>{kin?'Kinlend':'Medusa Fi'}</button>)}</div>}
    {stake&&<div className="vm-options">{[false,true].map(reverse=><button key={String(reverse)} aria-pressed={draft.reverse===reverse}
      onClick={()=>set({...empty,reverse})}>{reverse?'kHYPE → HYPE':'HYPE → kHYPE'}</button>)}</div>}
    <label>{mode==='borrow'?'Collateral':lend?'Supply amount':'Amount'} · {input}
      <input inputMode="decimal" maxLength={31} placeholder="0.00" value={draft.amount} onChange={e=>set({...draft,amount:e.target.value})}/></label>
    {draft.amount&&!amount&&<p>Enter a positive amount with up to {lend?6:18} decimals.</p>}
    {mode==='borrow'&&<><label>Borrow amount · USDC<input inputMode="decimal" maxLength={19} placeholder="0.00" value={draft.debt} onChange={e=>set({...draft,debt:e.target.value})}/></label>
      {draft.debt&&!debt&&<p>Enter a positive amount with up to 6 decimals.</p>}</>}
    {!stake&&<div className="vm-options">{[30,90,365].map(days=><button key={days} aria-pressed={draft.days===days} onClick={()=>set({...draft,days})}>{days} days</button>)}</div>}
    {error||stale?<p role="status">{error||'Market data expired. Refresh to recalculate.'}</p>:!market?<p role="status">Reading Elysium…</p>:
      <>{market.kind==='stake'?<>
        <div className="vm-card"><span>{amount?'Estimated output':'Market rate per '+input}</span>
          <strong>{show(convert(amount??wad,market.sqrt,market.hypeFirst!==draft.reverse))} {output}</strong>
          <Row label="Pricing" value="Aero CL · spot"/>
        </div>
        <p>kHYPE represents liquid-staked HYPE bridged to Elysium. This compares market prices, excluding fees and slippage. It does not mint or redeem a stake.</p>
      </>:<Credit data={market} amount={amount} debt={debt} days={draft.days} lending={lend}/>}
      <div className="vm-row"><a href={'https://elysium.kinetiq.xyz/address/'+(stake?pair:draft.kin?morpho:chamber)} target="_blank" rel="noreferrer">Market contract ↗</a><span>Block {market.block}</span></div></>}
    {tools&&<><button className="hype-vault-button" disabled={tools.busy||!valid||JSON.stringify(saved)===JSON.stringify(draft)} onClick={()=>save(draft)}>
      {JSON.stringify(saved)===JSON.stringify(draft)?'Scenario saved':saved?'Update scenario':'Save scenario'}</button>
      <p>Inputs are encrypted in this browser’s {tools.asset} Vault. Rates refresh when you reopen.</p>
      {saved&&<button disabled={tools.busy} onClick={()=>save(null)}>Remove saved scenario</button>}</>}
  </div>
}
