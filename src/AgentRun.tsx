import {useLayoutEffect,useRef,useState} from 'react'
import {keccak256,toHex} from 'viem'
import type {SupabaseClient} from '@supabase/supabase-js'
import type {VaultTools} from './Payroll'
import {total,type Batch} from './lib/payroll'
import {grant} from './lib/agent-grant'

type Props=VaultTools & {batch:Batch; db:SupabaseClient|null; approved:boolean; clear:()=>void}
export function AgentRun({batch,db,asset,vault,perform,update,busy,approved,clear}:Props){
  const [cap,limit]=useState('')
  const [minutes,duration]=useState(15)
  const [delay,timer]=useState(0)
  const [status,say]=useState('')
  const [code,show]=useState('')
  const [armed,setArmed]=useState(false)
  const cancel=useRef<()=>void>()
  const occupied=useRef(busy)
  useLayoutEffect(()=>{occupied.current=busy},[busy])
  useLayoutEffect(()=>()=>cancel.current?.(),[vault,batch.id,asset])
  if(asset==='VEYLORA'||batch.rows.some(r=>r.destination==='LINK'))return null
  if(!armed&&batch.rows.some(r=>r.hash))return null
  function arm(){
    if(!approved||cancel.current||busy)return
    if(window.top!==window.self){say('Open your Vault directly to authorise payments.');return}
    if(!delay&&!db){say('Agent connection unavailable. Choose a timer.');return}
    grant(batch,asset,cap,minutes) // Validate before the confirmation dialog.
    const value=total(batch.rows,asset)
    if(!window.confirm('Authorise one automatic mainnet run of '+value+' '+asset+' to '+batch.rows.length+' reviewed inboxes? Limit '+cap+' '+asset+'. '+(delay?'Starts in '+delay+' minute(s).':'Anyone with the one-time code can trigger it.')+' No further approval.'))return
    const auth=grant(batch,asset,cap,minutes)
    const due=Date.now()+delay*60000
    const trigger='vr1_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
    let channel:ReturnType<SupabaseClient['channel']>|undefined
    let started=false,requested=false,closed=false,interval:number
    function stop(reason=''){
      if(closed)return
      closed=true;auth.revoke();window.clearInterval(interval)
      window.removeEventListener('pagehide',stopOnExit)
      if(channel&&db)void db.removeChannel(channel)
      cancel.current=undefined;setArmed(false);show('');say(reason)
    }
    function stopOnExit(){stop('Permission closed. Check confirmed payments before restarting.')}
    function check(){
      if(closed)return
      if(!auth.open()){stop('Permission expired. Check payment history.');return}
      if(started||occupied.current||document.hidden||!(delay?Date.now()>=due:requested))return
      if(location.hash&&location.hash!=='#vault-payroll'){stopOnExit();return}
      perform(async active=>{
        if(started||closed||!active())return
        auth.start();started=true;show('');say('Processing approved payments…')
        let completed=false
        try{
          for(let i=0;i<batch.rows.length;i++){
            const verify=auth.reserve(i)
            await vault.run({type:'payout',id:batch.id,index:i,guard:row=>{
              if(!active()||document.hidden||closed||location.hash&&location.hash!=='#vault-payroll')throw Error('Agent session interrupted.')
              verify(row)
            }})
          }
          completed=true
        }finally{
          stop(completed?'Run confirmed.':'Run stopped. Check history before retrying.')
          const next=await vault.refresh()
          if(active())update(next)
        }
      })
    }
    cancel.current=stopOnExit;clear();setArmed(true)
    window.addEventListener('pagehide',stopOnExit)
    interval=window.setInterval(check,1000)
    const expiry=new Date(auth.expires).toLocaleTimeString()
    if(delay){say('Starts at '+new Date(due).toLocaleTimeString()+'. Expires at '+expiry+'.');return}
    say('Connecting…')
    try{
      channel=db!.channel('vr-'+keccak256(toHex(trigger)).slice(2))
      channel.on('broadcast',{event:'run'},({payload})=>{
        if(closed||requested||payload?.trigger!==trigger)return
        requested=true;show('');say('Request received. Keep this screen visible.');check()
      }).subscribe(state=>{
        if(closed||requested)return
        if(state==='SUBSCRIBED'){show(trigger);say('Waiting for one request. Expires at '+expiry+'.')}
        else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(state))stop('Connection ended. Permission revoked.')
      })
    }catch{stop('Could not connect. Permission revoked.')}
  }
  return <section className="hype-vault-form">
    <strong>Agent payments · optional</strong>
    <p>Only this exact run can execute once. Keep this Vault open and visible. Leaving payroll ends permission. Confirmed or submitted payments cannot be cancelled.</p>
    {!armed?<><label>Spending limit in {asset}<input inputMode="decimal" maxLength={29} value={cap} onChange={e=>limit(e.target.value)}/></label>
      <label>Start<select value={delay} onChange={e=>timer(Number(e.target.value))}>
        <option value={0}>On agent request</option><option value={1}>In 1 minute</option><option value={3}>In 3 minutes</option>
      </select></label>
      <label>Permission expires in<select value={minutes} onChange={e=>duration(Number(e.target.value))}>{[5,15,30,60].map(m=><option key={m} value={m}>{m} minutes</option>)}</select></label>
      {!delay&&<p>Anyone with the code can start this run. Give it only to a trusted agent. Its provider and VeyLora’s delivery service can see the code. No recipients or amounts are included.</p>}
      <button type="button" disabled={busy||!approved||!cap} onClick={()=>{try{arm()}catch{cancel.current?.();say('Check the limit, asset and recipient list.')}}}>Authorise one automatic run</button>
    </>:<>
      {code&&<label>One-time trigger · keep private<input readOnly value={code} autoComplete="off" onFocus={e=>e.target.select()}/></label>}
      <button type="button" onClick={()=>cancel.current?.()}>Revoke permission</button>
    </>}
    {status&&<p role="status">{status}</p>}
  </section>
}
