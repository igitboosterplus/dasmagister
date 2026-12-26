export interface Position {
  id: string
  name: string
  structure_id: string | null
  is_responsible_position: boolean
  is_active: boolean
}

export const positionFields = 'id,name,structure_id,is_responsible_position,is_active'
export const normalize = (s:string) => s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'')

export function isDirector(name?:string|null) {
  return ['dg','directeur general','directrice generale'].includes(normalize(name || ''))
}

export function isYaoundeLead(name?:string|null) {
  return normalize(name?.trim() || '') === 'responsable yaounde'
}

export function managesSite(p?: Pick<Position,'name'|'is_responsible_position'>) {
  return !!p && (p.is_responsible_position || ['responsable','responsable de cave','responsable de magasin'].includes(normalize(p.name)))
}

export function available(p:Position, structureId:string|null) {
  return p.is_active && (!p.structure_id || p.structure_id===structureId)
}

export function missingPositions(structures:{id:string;code:string|null}[], positions:Position[]) {
  const das=structures.find(s=>normalize(s.code||'')==='das-sarl')
  const mag=structures.find(s=>normalize(s.code||'')==='magistere')
  if(!das || !mag) return []
  const groups=[
    {structure_id:null, names:['DG','Comptable','Commercial','Responsable Yaoundé','Responsable Bafoussam']},
    {structure_id:mag.id, names:['Gérante de cave','Responsable de cave']},
    {structure_id:das.id, names:['Employé','Responsable de magasin','Magasinier']}
  ]
  return groups.flatMap(({structure_id,names})=>names
    .filter(name=>!positions.some(p=>normalize(p.name)===normalize(name)))
    .map(name=>({name,structure_id,is_responsible_position:managesSite({name,is_responsible_position:false})})))
}
