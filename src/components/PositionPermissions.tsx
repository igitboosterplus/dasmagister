import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { available, isYaoundeLead, normalize, type Position } from '@/lib/positions'
import { Button } from './ui/button'
import { Card } from './ui/card'
import { Input } from './ui/input'

const actions = {
  read: 'Consulter les demandes en attente',
  edit: 'Modifier les dates',
  approve: 'Approuver les demandes',
  reject: 'Refuser les demandes',
}
type Right = keyof typeof actions
type Org = {id:string; name:string}
type RequestRow = {id:string; name:string; kind:string; start:string; end:string; version:string}
type Queue = {rows:RequestRow[]; rights:Right[]}
const regional = (name='')=>['responsable yaounde','responsable bafoussam'].includes(normalize(name.trim()))

async function access<T>(op:string, payload:Record<string,string|string[]> = {}) {
  const {data,error} = await supabase.rpc('position_access',{op,payload})
  if(error) throw new Error(error.code==='PGRST202' ? 'La mise à jour des permissions doit être installée dans Supabase.' : error.message)
  return data as unknown as T
}

export function PositionPermissions({structures,positions}:{structures:Org[];positions:Position[]}) {
  const {profile,isSuperAdmin}=useAuth()
  const orgs=structures.filter(s=>isSuperAdmin || s.id===profile?.structure_id)
  const [structure,setStructure]=useState('')
  const [position,setPosition]=useState('')
  const org=orgs.find(s=>s.id===structure)?.id || orgs[0]?.id
  const posts=positions.filter(p=>org && available(p,org))
  const pos=posts.find(p=>p.id===position)?.id || posts[0]?.id
  const style="block w-full mt-1 h-10 rounded-md border bg-background px-3"
  return <Card className="p-5 space-y-4">
    <h2 className="font-semibold text-lg">Permissions par poste</h2>
    <p className="text-sm text-muted-foreground">Ces droits supplémentaires concernent tous les titulaires du poste dans la structure choisie. Les droits liés au rôle restent acquis.</p>
    <div className="grid gap-4 sm:grid-cols-2 text-sm">
      <label>Structure<select className={style} value={org||''} onChange={e=>{setStructure(e.target.value);setPosition('')}}>
        {orgs.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select></label>
      <label>Poste<select className={style} value={pos||''} onChange={e=>setPosition(e.target.value)}>
        {posts.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
    </div>
    {regional(posts.find(p=>p.id===pos)?.name) && <p className="rounded-md bg-muted p-3 text-sm">Ce poste couvre DAS et Magistère dans la ville indiquée. Réglez les permissions séparément pour chaque structure. Seuls les salariés affectés à un site actif de cette ville sont concernés.</p>}
    {org && pos ? <Editor key={org+pos} org={org} pos={pos}/> : <p>Aucun poste actif disponible.</p>}
  </Card>
}

function Editor({org,pos}:{org:string;pos:string}) {
  const [draft,setDraft]=useState<Right[]|null>(null)
  const query=useQuery({queryKey:['permissions',org,pos],queryFn:()=>access<Right[]>('get',{org,pos}),retry:false})
  const save=useMutation({
    mutationFn:(rights:Right[])=>access<Right[]>('save',{org,pos,rights}),
    onSuccess:async()=>{await query.refetch();setDraft(null)}
  })
  if(query.error) return <p role="alert">{query.error.message}</p>
  if(!query.data) return <p>Chargement des droits…</p>
  const rights=draft??query.data
  function toggle(key:Right) {
    save.reset()
    setDraft(rights.includes(key) ? key==='read'?[]:rights.filter(r=>r!==key) : Array.from(new Set<Right>(['read',...rights,key])))
  }
  return <>
    <fieldset disabled={save.isPending} className="rounded-lg border divide-y">
      <legend className="mx-3 px-2 font-medium">Demandes d’absence et de congé</legend>
      {(Object.keys(actions) as Right[]).map(key=><label key={key} className="flex items-center gap-3 p-3 cursor-pointer">
        <input type="checkbox" className="size-5 accent-primary" checked={rights.includes(key)} onChange={()=>toggle(key)}/>{actions[key]}
      </label>)}
    </fieldset>
    <p className="text-sm text-muted-foreground">Chaque action inclut la consultation. Décocher la consultation retire les quatre droits. Personne ne peut traiter sa propre demande dans cet espace.</p>
    <Button disabled={!draft || save.isPending} onClick={()=>draft && save.mutate(draft)}>Enregistrer les permissions</Button>
    {save.isSuccess && <p role="status">Permissions enregistrées.</p>}
    {save.error && <p role="alert">{save.error.message}</p>}
  </>
}

const kinds:Record<string,string>={leave:'Congé',authorized_absence:'Absence autorisée',sick:'Maladie',mission:'Mission',training:'Formation',other:'Autre'}
export function DelegatedRequests({regionalOnly=false,hideTeam=false}:{regionalOnly?:boolean;hideTeam?:boolean}){
  const {profile}=useAuth()
  if(!profile || profile.account_status!=='active') return null
  if(regional(profile.position_name||'')) return <>
    {!hideTeam && isYaoundeLead(profile.position_name) && <LocalTeam employee={profile.id}/>}
    <RequestList employee={profile.id} code="das-sarl" />
    <RequestList employee={profile.id} code="magistere" />
  </>
  return regionalOnly ? null : <RequestList employee={profile.id} code="" />
}

function LocalTeam({employee}:{employee:string}) {
  const team=useQuery({
    queryKey:['yaounde-personnel',employee],
    queryFn:async()=>{
      const {data,error}=await supabase.rpc('yaounde_personnel')
      if(error) throw error
      return data as unknown as {name:string;org:string;job:string|null;sites:string}[]
    }
  })
  return <Card className="p-5 space-y-3">
    <h2 className="font-semibold">Personnel de Yaoundé · DAS et Magistère</h2>
    {team.isError ? <p role="alert">Liste régionale indisponible.</p> : !team.data ? <p>Chargement…</p> :
      !team.data.length ? <p>Aucun salarié affecté à un site actif de Yaoundé.</p> :
      <ul className="divide-y max-h-80 overflow-auto">{team.data.map((row,i)=>
        <li key={i} className="py-2"><strong>{row.name}</strong> · {row.job || 'Poste non renseigné'}
          <p className="text-sm text-muted-foreground">{row.org} · {row.sites}</p></li>)}</ul>}
  </Card>
}

function RequestList({employee,code}:{employee:string;code:string}){
  const query=useQuery({queryKey:['delegated',employee,code],queryFn:()=>access<Queue|null>('list',{code}),retry:false})
  const mutation=useMutation({
    mutationFn:({op,data}:{op:Right;data:Record<string,string>})=>access(op,{...data,code}),
    onSettled:async()=>{await query.refetch()}
  })
  if(!query.data) return null
  const {rights,rows}=query.data
  return <Card className="p-5 space-y-3">
    <h2 className="font-semibold">{code && (code==='das-sarl'?'DAS · ':'Magistère · ')}Demandes d’absence en attente ({rows.length})</h2>
    {mutation.error && <p role="alert">{mutation.error.message}</p>}
    {mutation.isSuccess && <p role="status">Demande mise à jour.</p>}
    {rows.map(row=>{
      function submit(op:Right, extra:Record<string,string>={}){
        mutation.mutate({op,data:{id:row.id,version:row.version,...extra}})
      }
      return <fieldset disabled={mutation.isPending} key={row.id+row.version} className="border-t pt-3 space-y-2">
        <p>{row.name} · {kinds[row.kind]||row.kind} · Du {row.start.split('-').reverse().join('/')} au {row.end.split('-').reverse().join('/')}</p>
        {rights.includes('edit') && <form className="flex flex-wrap gap-2" onSubmit={e=>{
          e.preventDefault()
          const fields=new FormData(e.currentTarget)
          submit('edit',{start:String(fields.get('start')),end:String(fields.get('end'))})
        }}>
          <Input className="w-auto" type="date" aria-label="Début" required name="start" defaultValue={row.start}/>
          <Input className="w-auto" type="date" aria-label="Fin" required name="end" defaultValue={row.end}/>
          <Button variant="outline">Modifier les dates</Button>
        </form>}
        <div className="flex flex-wrap gap-2">
          {rights.includes('approve') && <Button onClick={()=>window.confirm('Approuver la période enregistrée pour '+row.name+' ?') && submit('approve')}>Approuver</Button>}
          {rights.includes('reject') && <Button variant="destructive" onClick={()=>{
            const reason=window.prompt('Motif du refus pour '+row.name)?.trim()
            if(reason) submit('reject',{reason})
          }}>Refuser</Button>}
        </div>
      </fieldset>
    })}
  </Card>
}
