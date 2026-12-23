import { expect, it, vi } from 'vitest'
import { renderAttendance } from './attendancePdf'
import { buildReport } from './exportAttendance'
import { period } from './attendanceDates'

vi.mock('@/integrations/supabase/client',()=>({supabase:{from(table:string){
  const tables:Record<string,Record<string,unknown>[]> = {
    employees:['A','B'].map(id=>({id,structure_id:'S',account_status:'active',is_active:true,created_at:'2026-01-01',first_name:id,last_name:'Test',work_schedule_id:'shift'})),
    magistere_work_schedules:[{id:'shift',structure_id:'S',is_active:true}],
    attendances:[{employee_id:'A',attendance_date:'2026-01-01',check_in:'2026-01-01T08:10:00Z',late_minutes:10}],
    missions:[{employee_id:'A',structure_id:'S',status:'completed',title:'Visite',started_at:'2026-01-02'}],
    employee_absences:[{employee_id:'A',structure_id:'S',start_date:'2026-01-03',end_date:'2026-01-03',status:'approved',type:'leave'}]
  }
  let data = tables[table] || []
  return {
    select(){return this},order(){return this},gte(){return this},lte(){return this},or(){return this},neq(){return this},
    eq(k:string,v:unknown){data=data.filter(x=>x[k]===v);return this},
    in(k:string,v:unknown[]){data=data.filter(x=>v.includes(x[k]));return this},
    range(n:number){data=data.slice(n);return this},
    then(resolve:Function){resolve({data})}
  }
}}}))

it('handles Monday and leap years',()=>{
  expect(period('previous','2024-03-01')).toEqual(['2024-02-01','2024-02-29'])
  expect(period('week','2026-01-04')[0]).toBe('2025-12-29')
})

it('exports personal and team PDFs without counting today as absent',async()=>{
  for (const id of ['A',null]) {
    const book = await buildReport('S',id,'2026-01-01','2026-01-05','2026-01-05')
    expect(book.summary.length).toBe(id?1:2)
    expect(book.details.length).toBe(id?5:10)
    expect(book.summary[0]).toEqual(['Test A',1,1,10,1,1,1,3,1/3,0,'A'])
    const pdf = renderAttendance(book,'2026-01-01','2026-01-05','2026-01-05','Structure test',!!id)
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2)
    expect(pdf.output().startsWith('%PDF')).toBe(true)
  }
})
