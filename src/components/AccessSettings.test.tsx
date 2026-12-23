import {afterEach,expect,it,vi} from 'vitest'
import {render,screen,fireEvent,cleanup} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import AccessSettings from './AccessSettings'

const mock=vi.hoisted(()=>({role:'admin',target:'employee',lead:false,read:vi.fn(),write:vi.fn()}))
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({
  profile:{id:'self',is_active:true,account_status:'active',structure_id:'org'},role:mock.role,isSuperAdmin:false
})}))
vi.mock('@/hooks/use-toast',()=>({useToast:()=>({toast:vi.fn()})}))
vi.mock('@/integrations/supabase/client',()=>({supabase:{
  rpc:async(name:string,args:unknown)=>{mock.write(name,args);mock.target='manager';return {error:null}},
  from:(table:string)=>({
    select(){return this},eq(){return this},order(){return this},range(){return this},
    update(value:{is_responsible:boolean}){mock.write(table,value);mock.lead=value.is_responsible;return this},
    single:async()=>({error:null}),
    then(resolve:(result:unknown)=>void){
      mock.read()
      resolve({data:['self','admin','employee'].map(id=>({
        id,first_name:id,last_name:'Test',structure_id:'org',
        employee_roles:[{role:id==='employee'?mock.target:'admin'}],
        employee_sites:[{id:'link',is_active:true,is_responsible:mock.lead,sites:{name:'Centre',structure_id:'org'}}]
      }))})
    }
  })
}}))
function show(){
  render(<QueryClientProvider client={new QueryClient()}><AccessSettings/></QueryClientProvider>)
}
afterEach(()=>{cleanup();vi.clearAllMocks();mock.role='admin';mock.target='employee';mock.lead=false})
it('ne charge aucun compte pour un manager',()=>{
  mock.role='manager';show()
  expect(mock.read).not.toHaveBeenCalled()
})
it('protège les administrateurs et attend la validation de la promotion',async()=>{
  show()
  fireEvent.click(await screen.findByText('Gérer les accès'))
  fireEvent.change(screen.getByLabelText('Rôle',{selector:'dialog select, [role=dialog] select'}),{target:{value:'manager'}})
  expect(mock.write).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Enregistrer les accès'))
  await screen.findByText('Gérer les accès',{selector:'button'})
  expect(mock.write).toHaveBeenCalledWith('promote_employee_to_manager',{p_employee_id:'employee'})
})
it('enregistre la responsabilité du site sans changer le rôle',async()=>{
  show()
  fireEvent.click(await screen.findByText('Gérer les accès'))
  fireEvent.click(screen.getByLabelText('Centre'))
  fireEvent.click(screen.getByText('Enregistrer les accès'))
  expect(mock.write).toHaveBeenCalledWith('employee_sites',{is_responsible:true})
})
