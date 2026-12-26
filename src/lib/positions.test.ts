import { expect, it } from 'vitest'
import { available, missingPositions, managesSite, isDirector } from './positions'

it('reconnaît la direction générale sans inclure les adjoints',()=>{
  expect(isDirector('DG')).toBe(true)
  expect(isDirector('Directrice générale')).toBe(true)
  expect(isDirector('Directeur général adjoint')).toBe(false)
  expect(isDirector('Gérante de cave')).toBe(false)
})

const structures=[{id:'D',code:'Das-Sarl'},{id:'M',code:'MAGISTERE'}]
const rows=missingPositions(structures,[]).map((p,i)=>({...p,id:String(i),is_active:true}))
it('propose les postes communs et spécifiques à chaque structure',()=>{
  const names=(org:string)=>rows.filter(p=>available(p,org)).map(p=>p.name)
  expect(names('D')).toEqual(['DG','Comptable','Commercial','Responsable Yaoundé','Responsable Bafoussam','Employé','Responsable de magasin','Magasinier'])
  expect(names('M')).toEqual(['DG','Comptable','Commercial','Responsable Yaoundé','Responsable Bafoussam','Gérante de cave','Responsable de cave'])
  expect(rows.filter(managesSite).map(p=>p.name)).toEqual(['Responsable de cave','Responsable de magasin'])
})
it('préserve les postes existants et ne crée pas de doublon',()=>{
  expect(missingPositions(structures,rows.map(p=>({...p,name:p.name.toUpperCase()})))).toEqual([])
  expect(available({...rows[0],is_active:false},'D')).toBe(false)
})
