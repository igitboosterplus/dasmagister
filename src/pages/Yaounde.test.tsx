import {afterEach,expect,it,vi} from 'vitest'
import {render,screen,fireEvent,cleanup} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {MemoryRouter,Routes,Route} from 'react-router-dom'
import Yaounde from './Yaounde'

const state=vi.hoisted(()=>({position:'Responsable Yaoundé',rpc:vi.fn()}))
vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({role:'employee',profile:{
  id:'lead',is_active:true,account_status:'active',structure_code:'das-sarl',position_name:state.position
}})}))
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:state.rpc}}))
vi.mock('@/components/DashboardLayout',()=>({default:({children}:{children:React.ReactNode})=><>{children}</>}))
vi.mock('@/components/PositionPermissions',()=>({DelegatedRequests:()=>null}))
afterEach(()=>{cleanup();state.rpc.mockReset()})
function open(){
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/yaounde']}>
    <Routes><Route path="/yaounde" element={<Yaounde/>}/><Route path="/dashboard" element={<p>Accueil</p>}/></Routes>
  </MemoryRouter></QueryClientProvider>)
}
it('affiche les deux structures et permet de filtrer depuis un compte DAS',async()=>{
  state.position='Responsable Yaoundé'
  state.rpc.mockResolvedValue({data:[{id:'1',org:'Das-Sarl',name:'Agent A'},{id:'2',org:'Magistere',name:'Agent B'}]})
  open()
  await screen.findByText('Agent A')
  expect(screen.getByText('Agent B')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:/^Magistère/}))
  expect(screen.queryByText('Agent A')).toBeNull()
  expect(screen.getByText('Agent B')).toBeTruthy()
})
it('refuse un salarié DAS sans poste régional',async()=>{
  state.position='Commercial'
  open()
  await screen.findByText('Accueil')
  expect(state.rpc).not.toHaveBeenCalled()
})
