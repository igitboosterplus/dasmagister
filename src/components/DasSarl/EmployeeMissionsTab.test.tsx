import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { EmployeeMissionsTab } from './EmployeeMissionsTab'

const db=vi.hoisted(()=>({
  upload:vi.fn(),rpc:vi.fn(),
  mission:{id:'mission',status:'completed',title:'Visite à Bépanda',return_expected:false,
    completed_at:'2026-01-01T14:00:00Z',report_submitted_at:null as string|null}
}))
vi.mock('@/integrations/supabase/client',()=>({supabase:{
  storage:{from:()=>({upload:db.upload})},rpc:db.rpc,
  from:()=>({select(){return this},eq(){return this},in(){return this},order(){return {data:[{...db.mission,report_path:db.mission.report_submitted_at?db.upload.mock.calls[0][0]:null}]}}})
}}))
afterEach(()=>{cleanup();db.mission.report_submitted_at=null;vi.clearAllMocks()})
async function submit(){
  render(<EmployeeMissionsTab employeeId="employee"/>)
  const input=await screen.findByRole('textbox')
  fireEvent.change(input,{target:{value:'Équipe rencontrée.\nRéunion terminée.'}})
  fireEvent.click(screen.getByText('Soumettre le rapport'))
  return input
}
it('sends a written report as PDF on the file-only schema',async()=>{
  db.upload.mockResolvedValue({error:null})
  db.rpc.mockImplementation(async()=>{db.mission.report_submitted_at='2026-01-01T15:00:00Z';return {error:null}})
  await submit()
  await waitFor(()=>expect(db.rpc).toHaveBeenCalledTimes(1),{timeout:5000})
  const [path,file]=db.upload.mock.calls[0]
  expect(file.type).toBe('application/pdf')
  expect(file.size).toBeGreaterThan(500)
  expect(db.rpc).toHaveBeenCalledWith('record_mission_event',{action_name:'report',payload:{id:'mission',path}})
  expect(await screen.findByText('Télécharger le rapport')).toBeTruthy()
})
it('preserves the draft if storage fails',async()=>{
  db.upload.mockResolvedValue({error:{message:'Connexion interrompue'}})
  const input=await submit()
  await screen.findAllByText(/Connexion interrompue/)
  expect(input).toHaveValue('Équipe rencontrée.\nRéunion terminée.')
  expect(db.rpc).not.toHaveBeenCalled()
})
