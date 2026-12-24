import {expect,it,vi} from 'vitest'
import {render,screen,fireEvent} from '@testing-library/react'
import {MemoryRouter,useLocation} from 'react-router-dom'
import AppSidebar from './AppSidebar'

vi.mock('@/hooks/useAuth',()=>({useAuth:()=>({
  role:'employee',profile:{id:'regional',position_name:'Responsable Yaoundé',structure_id:'das'}
})}))
vi.mock('@/integrations/supabase/client',()=>({supabase:{}}))
function Path(){return <output>{useLocation().pathname}</output>}
it('ouvre les écrans manager pour les deux structures et conserve le pointage personnel',()=>{
  render(<MemoryRouter><AppSidebar/><Path/></MemoryRouter>)
  for(const [label,path] of Object.entries({
    'Tableau manager':'/dashboard/manager','Employés':'/employees','Sites':'/manager/sites',
    'Gestion pointage':'/manager/attendance','Rapports':'/reports/manager','Mon pointage':'/attendance',
    'Espace Das-Sarl':'/dassarl','Espace Magistère':'/magistere'
  })){
    fireEvent.click(screen.getByText(label))
    expect(screen.getByRole('status').textContent).toBe(path)
  }
  expect(screen.queryByText('Paramètres')).toBeNull()
})
