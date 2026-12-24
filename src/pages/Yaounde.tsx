import {useState} from 'react'
import {Navigate,useLocation} from 'react-router-dom'
import {useMutation,useQuery} from '@tanstack/react-query'
import {supabase} from '@/integrations/supabase/client'
import {useAuth} from '@/hooks/useAuth'
import {isYaoundeLead,normalize} from '@/lib/positions'
import DashboardLayout from '@/components/DashboardLayout'
import {DelegatedRequests} from '@/components/PositionPermissions'
import {Card} from '@/components/ui/card'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'

type Person={id:string;name:string;org:string;sites:string;job:string|null}
type Details={
  sites:{id:string;name:string;checked:boolean;lead:boolean}[]
  attendance:{id:string;day:string;site:string;arrival:string|null;departure:string|null;status:string|null}[]
  reports:{title:string;text:string|null;site:string}[]
}
type Payload=Record<string,string|string[]>
async function call<T>(op:string,payload:Payload={}){
  const {data,error}=await supabase.rpc('manage_yaounde',{op,payload})
  if(error) throw new Error(error.message)
  return data as unknown as T
}
const time=(s:string|null)=>s?new Date(s).toLocaleTimeString('fr-FR',{timeZone:'Africa/Douala',hour:'2-digit',minute:'2-digit'}):'—'

export default function Yaounde(){
  const {profile,loading}=useAuth()
  if(loading) return null
  if(!profile?.is_active || profile.account_status!=='active' || !isYaoundeLead(profile.position_name)) return <Navigate to="/dashboard" replace/>
  return <DashboardLayout><Region key={profile.id} actor={profile.id}/></DashboardLayout>
}

function Region({actor}:{actor:string}){
  const {pathname}=useLocation()
  const [org,setOrg]=useState('')
  const [search,setSearch]=useState('')
  const [id,setId]=useState('')
  const team=useQuery({queryKey:['yaounde',actor],queryFn:()=>call<Person[]>('team'),refetchInterval:60000,retry:1})
  const group=(p:Person)=>normalize(p.org).includes('magister')?'Magistère':'DAS'
  const rows=team.data?.filter(p=>(!org||group(p)===org)&&normalize([p.name,p.org,p.job,p.sites].join(' ')).includes(normalize(search)))??[]
  const selected=rows.find(p=>p.id===id)
  if(pathname==='/yaounde/demandes') return <main className="space-y-4">
    <h1 className="text-2xl font-bold">Demandes de Yaoundé</h1>
    <p>DAS et Magistère · Demandes d’absence et de congé selon vos permissions.</p>
    <DelegatedRequests hideTeam/>
  </main>
  return <main className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-sm font-semibold text-emerald-700">Direction régionale · DAS et Magistère</p>
      <h1 className="text-2xl font-bold">{pathname==='/yaounde'?'Tableau de bord de Yaoundé':'Personnel de Yaoundé'}</h1></div>
      <Button variant="outline" disabled={team.isFetching} onClick={()=>team.refetch()}>Actualiser</Button>
    </header>
    {team.data && !team.isError && <div className="grid grid-cols-3 gap-2 sm:gap-4">
      {['','DAS','Magistère'].map(label=><button key={label} aria-pressed={org===label}
        onClick={()=>{setOrg(label);setSearch('');setId('')}}
        className="rounded-xl border bg-card text-left p-3 sm:p-5 shadow-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
        <span className="text-xs sm:text-sm font-medium">{label||'Effectif total'}</span>
        <strong className="block text-3xl mt-1">{team.data.filter(p=>!label||group(p)===label).length}</strong>
      </button>)}
    </div>}
    <Card className="p-5 space-y-3">
      <h2 className="font-semibold">Personnel actif · {org||'Toutes les structures'}</h2>
      <p className="text-sm text-muted-foreground">Sélectionnez un salarié pour gérer ses sites, ses pointages et ses rapports de Yaoundé.</p>
      <Input placeholder="Rechercher par nom, structure, poste ou site" aria-label="Rechercher dans le personnel" value={search} onChange={e=>setSearch(e.target.value)}/>
      {team.isError ? <p role="alert">Personnel indisponible. Vérifiez la mise à jour SQL régionale.</p> :
        team.isPending ? <p>Chargement…</p> : !rows.length ? <p>Aucun salarié trouvé.</p> :
        <div className="divide-y max-h-72 overflow-auto">{rows.map(p=>
          <button key={p.id} aria-pressed={p.id===id} className="w-full text-left p-3 hover:bg-muted aria-pressed:bg-muted" onClick={()=>setId(p.id)}>
            <strong>{p.name}</strong> · {p.job || 'Poste non renseigné'}
            <span className="block text-sm text-muted-foreground">{p.org} · {p.sites}</span>
          </button>)}</div>}
    </Card>
    {selected && !team.isError && <Staff key={selected.id} actor={actor} person={selected} refresh={()=>team.refetch()}/>}
    {pathname==='/yaounde' && <DelegatedRequests hideTeam/>}
  </main>
}

function Staff({actor,person,refresh}:{actor:string;person:Person;refresh:()=>Promise<unknown>}){
  const [month,setMonth]=useState(()=>new Date(Date.now()+3600000).toISOString().slice(0,7))
  const id=person.id
  const details=useQuery({queryKey:['yaounde',actor,id,month],queryFn:()=>call<Details>('details',{id,month:month+'-01'})})
  const change=useMutation({
    mutationFn:({op,data}:{op:string;data:Payload})=>call(op,{id,...data}),
    onSettled:async()=>{await Promise.all([details.refetch(),refresh()])}
  })
  const data=details.data
  if(!data || details.isError) return <p>{details.isError?'Fiche indisponible.':'Chargement…'}</p>
  return <Card className="p-5 space-y-4">
    <h2 className="font-semibold text-lg">{person.name} · {person.org}</h2>
    <form key={JSON.stringify(data.sites)} onSubmit={e=>{
      e.preventDefault()
      const sites=new FormData(e.currentTarget).getAll('sites').map(String)
      change.mutate({op:'sites',data:{sites}})
    }}>
      <fieldset disabled={change.isPending} className="flex flex-wrap gap-4 items-center">
        <legend className="font-medium mb-2">Sites de Yaoundé</legend>
        {data.sites.map(s=><label key={s.id} className="flex items-center gap-2">
          <input type="checkbox" name="sites" value={s.id} defaultChecked={s.checked} disabled={s.lead}/>
          {s.name}{s.lead && <><input type="hidden" name="sites" value={s.id}/> (responsable)</>}
        </label>)}
        <Button variant="outline">Enregistrer les sites</Button>
      </fieldset>
    </form>
    {change.error && <p role="alert">{change.error.message}</p>}
    {change.isSuccess && <p role="status">Modification enregistrée.</p>}
    <label className="flex items-center gap-3 border-t pt-4">Mois
      <Input className="w-auto" type="month" value={month} disabled={change.isPending} onChange={e=>e.target.value && setMonth(e.target.value)}/>
    </label>
    <h3 className="font-medium">Pointages ({data.attendance.length})</h3>
    {data.attendance.map(a=><div key={a.id} className="flex gap-3 items-center justify-between flex-wrap border-b pb-2">
      <span>{a.day.split('-').reverse().join('/')} · {a.site} · {time(a.arrival)} – {time(a.departure)}</span>
      {a.status==='valid'?'Validé':<Button disabled={change.isPending} onClick={()=>{
        if(window.confirm('Valider ce pointage pour '+person.name+' ?')) change.mutate({op:'approve',data:{attendance:a.id}})
      }}>Valider</Button>}
    </div>)}
    <h3 className="font-medium">Rapports des sites ({data.reports.length})</h3>
    {data.reports.map((r,i)=><details key={i}><summary className="cursor-pointer">{r.title} · {r.site}</summary><p className="whitespace-pre-wrap">{r.text || 'Sans description'}</p></details>)}
  </Card>
}
