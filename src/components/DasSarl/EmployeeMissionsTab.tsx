import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import type { Database, Json } from '@/integrations/supabase/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Camera, Paperclip } from 'lucide-react'
import { missionReportPdf } from './missionReportPdf'

type Mission = Database['public']['Tables']['missions']['Row']
const bucket = supabase.storage.from('mission-reports')
const stamp = (s:string) => new Date(s).toLocaleString('fr-FR',{timeZone:'Africa/Douala',dateStyle:'short',timeStyle:'short'})

function MissionFile({path}:{path:string}) {
  const [failed,setFailed]=useState(false)
  return <Button type="button" variant="outline" onClick={async()=>{
    const {data,error}=await bucket.download(path)
    setFailed(!!error)
    if(!data)return
    const link=document.createElement('a')
    link.href=URL.createObjectURL(data)
    link.download='Rapport-'+path.split('/').pop()
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }}>{failed?'Échec • Réessayer':'Télécharger le rapport'}</Button>
}

export function MissionReport({mission:m}:{mission:Mission}) {
  function downloadText(){
    const content=['RAPPORT DE MISSION',m.title,m.location,
      m.started_at && 'Début : '+stamp(m.started_at),
      m.completed_at && 'Fin : '+stamp(m.completed_at),
      m.report_submitted_at && 'Soumis le '+stamp(m.report_submitted_at),
      '\n'+m.report_text].filter(Boolean).join('\r\n')
    const link=document.createElement('a')
    link.href=URL.createObjectURL(new Blob(['\uFEFF',content],{type:'text/plain;charset=utf-8'}))
    link.download='Rapport-mission-'+m.id+'.txt'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
  return <div className="w-full space-y-2">
    {m.report_text && <details className="rounded-lg border p-3">
      <summary className="cursor-pointer font-medium">Lire le rapport rédigé</summary>
      <p className="my-3 whitespace-pre-wrap break-words text-sm">{m.report_text}</p>
      <Button type="button" variant="outline" onClick={downloadText}>Télécharger le texte</Button>
    </details>}
    {m.report_path && <MissionFile path={m.report_path}/>}
  </div>
}

export function EmployeeMissionsTab({employeeId}:{employeeId:string}) {
  const [items,setItems]=useState<Mission[]>([])
  const [open,setOpen]=useState(false)
  const [mode,setMode]=useState('')
  const [selected,select]=useState('')
  const [expected,expectReturn]=useState('')
  const [busy,setBusy]=useState(false)
  const [message,notify]=useState('')
  const [files,setFiles]=useState<Record<string,File>>({})
  const [drafts,setDrafts]=useState<Record<string,string>>({})
  const [reportStatus,setReportStatus]=useState<{id:string;message:string}|null>(null)
  const load=useCallback(async()=>{
    const {data,error}=await supabase.from('missions').select('*').eq('employee_id',employeeId)
      .in('status',['assigned','in_progress','completed']).order('planned_start',{ascending:false})
    if(error)notify('Impossible de charger les missions.')
    else setItems(data)
  },[employeeId])
  useEffect(()=>{void load()},[load])
  const active=items.find(x=>x.status==='in_progress')
  const assigned=items.filter(x=>x.status==='assigned')
  const finished=items.filter(x=>x.status==='completed')
    .sort((a,b)=>(b.completed_at||'').localeCompare(a.completed_at||''))
  function proposeReturn(m:Mission){
    return !!(m.shift_ends_at && m.completed_at && !m.returned_at && !m.return_decided_at &&
      Date.parse(m.completed_at)<Date.parse(m.shift_ends_at) && Date.now()<Date.parse(m.shift_ends_at))
  }
  async function send(action:string,id?:string,form?:FormData,decision?:boolean){
    if(busy)return
    setBusy(true)
    notify('')
    try{
      const payload:Record<string,Json>={}
      if(id)payload.id=id
      if(decision!==undefined)payload.expected=decision
      if(form){
        payload.expected=expected==='yes'
        if(!id)for(const key of ['title','location','description'])payload[key]=String(form.get(key)||'').trim()
      }
      if(action==='start'||action==='finish'){
        const pos=await new Promise<GeolocationPosition>((resolve,reject)=>{
          if(!navigator.geolocation)return reject(new Error('Géolocalisation indisponible.'))
          navigator.geolocation.getCurrentPosition(resolve,()=>reject(new Error('Activez la localisation et réessayez.')),{enableHighAccuracy:true,timeout:20000})
        })
        payload.lat=pos.coords.latitude
        payload.lon=pos.coords.longitude
      }
      if(action==='report' && id){
        setReportStatus({id,message:'Envoi du rapport…'})
        const mission=items.find(m=>m.id===id)
        if(!mission)throw new Error('Mission introuvable.')
        const text=drafts[id]?.trim()
        let file=files[id]
        if(text && !Object.hasOwn(mission,'report_text')){
          file=await missionReportPdf(mission,text,file)
        }else if(text)payload.text=text
        if(file){
        if(!file || !file.size || file.size>15728640)throw new Error('Choisissez un fichier non vide de 15 Mo maximum.')
        const ext=file.name.split('.').pop()?.toLowerCase()
        if(!ext || !/^(pdf|docx?|png|jpe?g|webp|heic|heif)$/.test(ext))throw new Error('Utilisez un PDF, un document Word ou une photo.')
        const path=employeeId+'/'+id+'/'+crypto.randomUUID()+'.'+ext
        const {error}=await bucket.upload(path,file)
        if(error)throw new Error('Échec du dépôt : '+error.message)
        payload.path=path
        }
      }
      const {error}=await supabase.rpc('record_mission_event',{action_name:action,payload})
      if(error)throw new Error(error.code==='PGRST202'?'La mise à jour des missions doit être activée sur la base.':error.message)
      setMode('');select('');expectReturn('')
      setOpen(false)
      notify(action==='start'?'Mission démarrée.':action==='return'?'Retour déclaré.':action==='decide_return'?
        (decision?'Retour au bureau prévu. Déclarez votre arrivée une fois sur place.':'Retour non prévu.'):
        action==='finish'?'Mission terminée. Vous pouvez maintenant soumettre votre rapport.':'Rapport déposé.')
      await load()
      if(action==='report' && id)setReportStatus({id,message:'Rapport transmis.'})
    }catch(e){
      const reason=e instanceof Error?e.message:'Action impossible. Réessayez.'
      notify(reason)
      if(action==='report' && id)setReportStatus({id,message:reason})
    }
    finally{setBusy(false)}
  }
  function upload(m:Mission){
    const file=files[m.id]
    const draft=drafts[m.id]||''
    const pick=(f?:File)=>{if(f)setFiles(old=>({...old,[m.id]:f}))}
    return <div className="space-y-2">
      <label className="block font-medium">Rédiger le rapport de mission
        <textarea className="mt-2 block w-full rounded-md border bg-background p-3 font-normal"
          rows={6} maxLength={20000} value={draft}
          placeholder="Décrivez le travail effectué, les résultats obtenus, les difficultés rencontrées et les suites à donner."
          onChange={e=>setDrafts({...drafts,[m.id]:e.target.value})}/>
      </label>
      <p className="text-xs text-muted-foreground">{draft.length} / 20 000 caractères</p>
      <p>Vous pouvez joindre un PDF, un document Word ou une photo, avec ou sans texte (15 Mo maximum).</p>
      <div className="flex flex-wrap gap-2">
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border p-2 focus-within:ring-2">
          <Paperclip size={16}/>Choisir un fichier
          <input className="sr-only" type="file" accept=".pdf,.doc,.docx,image/*" onChange={e=>pick(e.target.files?.[0])}/>
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border p-2 focus-within:ring-2">
          <Camera size={16}/>Prendre une photo
          <input className="sr-only" type="file" capture="environment" accept="image/*" onChange={e=>pick(e.target.files?.[0])}/>
        </label>
      </div>
      {file && <p className="break-all">{file.name} <Button type="button" variant="ghost"
        onClick={()=>setFiles(old=>{const copy={...old};delete copy[m.id];return copy})}>Retirer</Button></p>}
      <div className="flex gap-2 flex-wrap">
        <Button type="button" disabled={busy || (!file && !draft.trim())} onClick={()=>send('report',m.id)}>
          Soumettre le rapport
        </Button>
      </div>
      {reportStatus?.id===m.id && <p role="status" className="font-medium">{reportStatus.message}</p>}
    </div>
  }
  return <fieldset disabled={busy} className="space-y-4 text-sm min-w-0">
    {!active && <Button type="button" onClick={()=>setOpen(!open)}>{open?'Fermer':'Je vais en mission'}</Button>}
    {busy && <p>Enregistrement en cours…</p>}
    {message && <p role="status">{message}</p>}
    {active && <div className="space-y-3">
      <strong>En mission • {active.title}</strong>
      <p>{active.location} · Départ {stamp(active.started_at||active.planned_start)} · {active.return_expected==null?'Retour non précisé':active.return_expected?'Retour prévu':'Sans retour prévu'}</p>
      <Button type="button" onClick={()=>send('finish',active.id)}>Mission terminée</Button>
    </div>}
    {open && !active && <form className="space-y-4" onSubmit={e=>{
      e.preventDefault()
      void send('start',mode==='assigned'?selected:undefined,new FormData(e.currentTarget))
    }}>
      <div className="flex gap-3 flex-wrap">
        {['assigned','personal'].map(key=><label key={key} className="flex items-center gap-2 border rounded-lg p-3 cursor-pointer">
          <input type="radio" name="origin" required checked={mode===key} onChange={()=>{setMode(key);select('')}}/>
          {key==='assigned'?'Attribuée par un responsable':'Initiative personnelle'}
        </label>)}
      </div>
      {mode==='assigned' && (assigned.length?assigned.map(m=><label key={m.id} className="block border rounded-lg p-3 cursor-pointer">
        <input type="radio" name="mission" required checked={selected===m.id} onChange={()=>select(m.id)}/> <strong>{m.title}</strong> · {m.location} · {stamp(m.planned_start)}
        <p>{m.description}</p>
      </label>):<p>Aucune mission attribuée en attente.</p>)}
      {mode==='personal' && <div className="grid gap-3">
        <label>Objet de la mission<Input name="title" maxLength={200} required/></label>
        <label>Quartier et lieu de destination<Input name="location" maxLength={200} required/></label>
        <label>Travail à effectuer<Input name="description" required maxLength={2000}/></label>
      </div>}
      {(selected || mode==='personal') && <>
        <fieldset className="space-x-4"><legend className="mb-2">Un retour en entreprise est-il prévu après la mission ?</legend>
          {['yes','no'].map(key=><label key={key}><input type="radio" required name="return" checked={expected===key} onChange={()=>expectReturn(key)}/> {key==='yes'?'Oui':'Non'}</label>)}
        </fieldset>
        <Button type="submit">Démarrer la mission</Button>
      </>}
    </form>}
    {finished.map(m=><details key={m.id} className="border-t pt-3 space-y-3"
      open={!!(proposeReturn(m) || m.return_expected&&!m.returned_at || !m.report_submitted_at && m.return_expected!=null)}>
      <summary className="cursor-pointer">{m.title} · {stamp(m.completed_at||m.planned_start)} · {m.report_submitted_at?'Rapport déposé':m.return_expected==null?'Ancienne mission':'Rapport attendu'}</summary>
      <p>Début : {m.started_at?stamp(m.started_at):'Non renseigné'} · Fin : {m.completed_at?stamp(m.completed_at):'Non renseignée'}</p>
      {proposeReturn(m) ? <div className="rounded-lg bg-muted p-3 space-y-2">
        <p>Votre journée de travail se termine le {stamp(m.shift_ends_at!)}. Prévoyez-vous de retourner au bureau ?</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={()=>send('decide_return',m.id,undefined,true)}>Oui, je retourne au bureau</Button>
          <Button type="button" variant="outline" onClick={()=>send('decide_return',m.id,undefined,false)}>Non</Button>
        </div>
      </div> : m.return_expected && (m.returned_at?<p>Retour déclaré le {stamp(m.returned_at)}</p>:<Button type="button" variant="outline" onClick={()=>send('return',m.id)}>Je suis de retour en entreprise</Button>)}
      {m.report_submitted_at?<MissionReport mission={m}/>:upload(m)}
    </details>)}
  </fieldset>
}
