import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ShieldCheck, Lock } from 'lucide-react'
import { supabase } from '@/integrations/supabase/client'
import { useAuth, type AppRole } from '@/hooks/useAuth'
import { isYaoundeLead, normalize } from '@/lib/positions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useToast } from '@/hooks/use-toast'

const labels:Record<AppRole,string>={employee:'Employé',manager:'Manager',admin:'Administrateur'}
const permissions=[
  ['Pointage et missions','Personnel','—','—'],
  ['Rapports','Personnels','Équipe','Administration'],
  ['Gestion du personnel','—','Structure','Oui'],
  ['Gestion des sites','Si responsable','Structure','—'],
  ['Suivi des pointages','—','Équipe','Oui'],
  ['Paramètres et accès','—','—','Oui'],
]
type Assignment={id:string;is_active:boolean;is_responsible:boolean;sites:{name:string;structure_id:string}|null}
type Staff={
  id:string;first_name:string;last_name:string;structure_id:string
  structures:{name:string}|null;positions:{name:string}|null
  employee_roles:{role:AppRole}[]|{role:AppRole}|null
  employee_sites:Assignment[]
}
function currentRole(row:Staff){
  const roles=row.employee_roles
  return Array.isArray(roles)?roles.length===1?roles[0].role:null:roles?.role
}
const fullName=(p:Staff)=>[p.first_name,p.last_name].join(' ').trim()
const selectClass='rounded-md border bg-background h-10 px-3 text-sm max-w-full'

export default function AccessSettings(){
  const {profile,role,isSuperAdmin}=useAuth()
  const {toast}=useToast()
  const [search,setSearch]=useState('')
  const [org,setOrg]=useState('')
  const [filter,setFilter]=useState('')
  const [person,setPerson]=useState<Staff|null>(null)
  const [next,setNext]=useState<AppRole>('employee')
  const [site,setSite]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const allowed=role==='admin' && profile?.is_active && profile.account_status==='active' && !!profile.structure_id
  const query=useQuery({
    queryKey:['access-settings',profile?.id,profile?.structure_id,isSuperAdmin],
    enabled:!!allowed,
    queryFn:async()=>{
      const rows:Staff[]=[]
      for(;;){
        const request=supabase.from('employees').select(`
          id,first_name,last_name,structure_id,structures(name),positions(name),employee_roles(role),
          employee_sites!employee_sites_employee_id_fkey(id,is_active,is_responsible,sites(name,structure_id))
        `).eq('account_status','active').eq('is_active',true).order('last_name').order('id').range(rows.length,rows.length+199)
        if(!isSuperAdmin)request.eq('structure_id',profile!.structure_id!)
        const {data,error}=await request
        if(error)throw error
        rows.push(...data as unknown as Staff[])
        if(data.length<200)return rows
      }
    }
  })
  if(!allowed)return null
  const staff=query.data||[]
  const structures=new Map(staff.map(p=>[p.structure_id,p.structures?.name||'Sans structure'] as const))
  const visible=staff.filter(p=>(!org||p.structure_id===org)&&(!filter||filter===currentRole(p))&&
    normalize(fullName(p)+' '+(p.positions?.name||'')).includes(normalize(search)))
  const editable=(p:Staff)=>p.id!==profile.id && !!p.structure_id &&
    (isSuperAdmin||p.structure_id===profile.structure_id) && ['employee','manager'].includes(currentRole(p)||'')
  const before=person&&currentRole(person)
  const links=person?.employee_sites.filter(a=>a.is_active && a.sites?.structure_id===person.structure_id)||[]
  const selected=links.find(a=>a.id===site)
  const changingRole=next!==before
  async function save(){
    if(!person||!editable(person)||busy||!before)return
    setBusy(true)
    setError('')
    try{
      if(changingRole){
        if(next==='manager' && before==='employee'){
          const {error}=await supabase.rpc('promote_employee_to_manager',{p_employee_id:person.id})
          if(error)throw error
        }else if(next==='employee' && before==='manager'){
          const {error}=await supabase.from('employee_roles').update({role:'employee'})
            .eq('employee_id',person.id).eq('role','manager').select('employee_id').single()
          if(error)throw error
        }else return
      }else if(selected && before==='employee'){
        const {error}=await supabase.from('employee_sites').update({is_responsible:!selected.is_responsible})
          .eq('employee_id',person.id).eq('id',selected.id).eq('is_active',true)
          .eq('is_responsible',selected.is_responsible).select('id').single()
        if(error)throw error
      }else return
      const refreshed=await query.refetch()
      const saved=refreshed.data?.find(p=>p.id===person.id)
      if(refreshed.isError||!saved||currentRole(saved)!==next||(!changingRole &&
        !saved.employee_sites.some(a=>a.id===selected?.id&&a.is_responsible!==selected?.is_responsible))){
        setError('Enregistrement à vérifier. Fermez la fenêtre et actualisez la liste avant toute nouvelle action.')
        return
      }
      setPerson(null)
      toast({title:'Accès mis à jour',description:fullName(person)+' · Reconnexion recommandée.'})
    }catch{
      setError('Modification non confirmée. Vérifiez vos droits et les affectations du salarié, puis actualisez la liste.')
    }finally{setBusy(false)}
  }
  return <Card className="p-4 md:p-6 space-y-5">
    <div>
      <h2 className="font-semibold text-lg flex gap-2 items-center"><ShieldCheck className="text-primary"/>Gestion des accès</h2>
      <p className="text-muted-foreground text-sm mt-1">Comptes actifs · {isSuperAdmin?'Toutes les structures':profile.structure_name}</p>
    </div>
    <details className="border rounded-lg p-3 text-sm">
      <summary className="cursor-pointer font-medium">Comparer les permissions par rôle</summary>
      <div className="overflow-x-auto"><table className="w-full text-left mt-3">
        <thead><tr>{['Fonction',...Object.values(labels)].map(v=><th key={v} className="p-2">{v}</th>)}</tr></thead>
        <tbody>{permissions.map(row=><tr key={row[0]} className="border-t">{row.map((v,i)=><td className="p-2" key={i}>{v}</td>)}</tr>)}</tbody>
      </table></div>
      <p className="text-muted-foreground mt-3">Accès standard. Les responsabilités RH, les sites attribués et le statut de super administrateur peuvent modifier les accès effectifs.</p>
    </details>
    <div className="flex gap-2 flex-wrap">
      <Input aria-label="Rechercher un salarié" placeholder="Nom ou poste…" className="flex-1 min-w-40" value={search} onChange={e=>setSearch(e.target.value)}/>
      {isSuperAdmin&&<select aria-label="Structure" className={selectClass} value={org} onChange={e=>setOrg(e.target.value)}>
        <option value="">Toutes les structures</option>
        {[...structures].map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>}
      <select aria-label="Rôle" className={selectClass} value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">Tous les rôles</option>
        {Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}
      </select>
    </div>
    {query.isLoading?<p>Chargement…</p>:query.isError?<p role="alert">Impossible de charger les accès. <Button onClick={()=>query.refetch()}>Réessayer</Button></p>:
      !visible.length?<p>Aucun compte actif correspondant.</p>:<ul className="divide-y">
      {visible.map(p=>{
        const r=currentRole(p)
        const sites=p.employee_sites.filter(a=>a.is_active&&a.is_responsible).map(a=>a.sites?.name).filter(Boolean)
        return <li key={p.id} className="flex flex-wrap gap-3 items-center py-3 text-sm">
          <div className="flex-1 min-w-40"><strong>{fullName(p)}</strong>
            <p className="text-muted-foreground">{p.positions?.name||'Sans poste'} · {p.structures?.name}</p>
            {!!sites.length&&<p>Responsable de site · {sites.join(', ')}</p>}
          </div>
          <span className="bg-muted rounded px-2 py-1">{p.id===profile.id&&isSuperAdmin?'Super administrateur':isYaoundeLead(p.positions?.name)?'Manager · Yaoundé':r?labels[r]:'Rôle à vérifier'}</span>
          {editable(p)&&r?<Button variant="outline" size="sm" onClick={()=>{setPerson(p);setNext(r);setSite('');setError('')}}>Gérer les accès</Button>:
            <span className="flex items-center gap-1 text-muted-foreground"><Lock size={14}/>Protégé</span>}
        </li>
      })}
    </ul>}
    <Dialog open={!!person} onOpenChange={v=>{if(!v&&!busy)setPerson(null)}}>
      {person&&before&&<DialogContent>
        <DialogHeader><DialogTitle>Gérer les accès</DialogTitle>
          <DialogDescription>{fullName(person)} · {person.structures?.name} · {isYaoundeLead(person.positions?.name)?'Manager · Yaoundé':labels[before]}</DialogDescription>
        </DialogHeader>
        <label className="grid gap-2 text-sm">Rôle
          <select disabled={busy} value={next} className={selectClass} onChange={e=>{setNext(e.target.value as AppRole);setSite('');setError('')}}>
            <option value="employee">{isYaoundeLead(person.positions?.name)?'Manager · Yaoundé':'Employé'}</option><option disabled={isYaoundeLead(person.positions?.name)} value="manager">Manager</option>
          </select>
        </label>
        {isYaoundeLead(person.positions?.name) && <p>Manager de Yaoundé · DAS et Magistère. Les droits de management sont liés au poste et limités aux sites de Yaoundé.</p>}
        {changingRole?<p className="text-sm bg-muted p-3 rounded">{next==='manager'?
          'Accorde la gestion du personnel, des sites, des rapports et des pointages de la structure. Le menu de pointage personnel peut disparaître.':
          'Retire le rôle manager. Les permissions RH et les responsabilités de site existantes sont conservées.'}</p>:
        before==='employee'&&<fieldset disabled={busy} className="space-y-2 text-sm">
          <legend className="font-medium">Responsabilité de site</legend>
          {!links.length&&<p>Affectez d’abord ce salarié à un site dans Employés.</p>}
          {links.map(a=><label key={a.id} className="flex items-center gap-2">
            <input type="checkbox" checked={site===a.id?!a.is_responsible:a.is_responsible}
              disabled={!!site&&site!==a.id || !a.is_responsible&&links.some(l=>l.is_responsible)}
              onChange={()=>setSite(site===a.id?'':a.id)}/>{a.sites?.name}
          </label>)}
          {links.some(a=>a.is_responsible)&&links.length>1&&<p>Retirez la responsabilité actuelle avant de changer de site.</p>}
          {selected&&<p>{selected.is_responsible?'Retirer':'Accorder'} la gestion du site {selected.sites?.name} sans changer l’affectation.</p>}
        </fieldset>}
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={()=>setPerson(null)}>Annuler</Button>
          <Button disabled={busy||(!changingRole&&!selected)} onClick={save}>{busy?'Enregistrement…':'Enregistrer les accès'}</Button>
        </div>
      </DialogContent>}
    </Dialog>
  </Card>
}
