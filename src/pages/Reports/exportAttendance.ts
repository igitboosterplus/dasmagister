import { renderAttendance } from './attendancePdf'
import { supabase } from '@/integrations/supabase/client'
import { day } from './attendanceDates'

async function pages<T>(request:(offset:number)=>PromiseLike<{data:T[] | null,error:unknown}>) {
  const result:T[] = []
  for (;;) {
    const {data,error} = await request(result.length)
    if (error || !data) throw new Error('Lecture des données impossible. Vérifiez vos droits et votre connexion.')
    if (!data.length) return result
    result.push(...data)
  }
}

const clock = new Intl.DateTimeFormat('fr-FR',{timeZone:'Africa/Douala',hour:'2-digit',minute:'2-digit'})
const time = (s:string|null) => s ? clock.format(new Date(s)) : ''
const reasons = {leave:'Congé',sick:'Maladie',training:'Formation',authorized_absence:'Absence autorisée',other:'Autre absence',mission:'Mission'}

export async function buildReport(structure:string, personal:string|null, start:string,end:string,today:string) {
  const summary: (string | number)[][] = []
  const details: (string | number)[][] = []
  const submissions: {id:string,date:string,title:string}[] = []
  const staff = await pages(n=>{
    const q = supabase.from('employees').select('id,first_name,last_name,site_id,work_schedule_id,approved_at,created_at')
      .eq('structure_id',structure).eq('account_status','active').eq('is_active',true)
      .order('last_name').order('id').range(n,n+499)
    return personal ? q.eq('id',personal) : q
  })
  const [plans,shifts] = await Promise.all([
    pages(n=>supabase.from('site_work_schedules').select('site_id,day_of_week,is_working_day').order('id').range(n,n+499)),
    pages(n=>supabase.from('magistere_work_schedules').select('id').eq('structure_id',structure).eq('is_active',true).order('id').range(n,n+499))
  ])
  for (let i=0;i<staff.length;i+=40) {
    const batch = staff.slice(i,i+40)
    const ids = batch.map(e=>e.id)
    const [logs,absences,missions,links,reports] = await Promise.all([
      pages(n=>supabase.from('attendances').select('employee_id,attendance_date,check_in,check_out,late_minutes,validation_status')
        .in('employee_id',ids).gte('attendance_date',start).lte('attendance_date',end).order('check_in').order('id').range(n,n+499)),
      pages(n=>supabase.from('employee_absences').select('employee_id,start_date,end_date,type')
        .in('employee_id',ids).eq('structure_id',structure).eq('status','approved').lte('start_date',end).gte('end_date',start).order('id').range(n,n+499)),
      pages(n=>supabase.from('missions').select('*')
        .in('employee_id',ids).eq('structure_id',structure).in('status',['completed','in_progress']).order('id').range(n,n+499)),
      pages(n=>supabase.from('employee_sites').select('employee_id,site_id,assigned_at').eq('is_active',true).in('employee_id',ids).order('id').range(n,n+499)),
      pages(n=>supabase.from('reports').select('employee_id,author_employee_id,title,submitted_at')
        .eq('structure_id',structure).or('author_employee_id.in.('+ids.join(',')+'),and(author_employee_id.is.null,employee_id.in.('+ids.join(',')+'))')
        .neq('status','draft').gte('submitted_at',start+'T00:00:00+01:00').lte('submitted_at',end+'T23:59:59.999999+01:00')
        .order('submitted_at').order('id').range(n,n+499))
    ])
    for (const person of batch) {
      const id = person.id
      for (const r of reports) if ((r.author_employee_id || r.employee_id)===id)
        submissions.push({id,date:day(r.submitted_at),title:r.title})
      const name = person.last_name+' '+person.first_name
      const since = day(person.approved_at || person.created_at)
      if (since > end) continue
      const entries = logs.filter(x=>x.employee_id===id)
      const leaves = absences.filter(x=>x.employee_id===id)
      const trips = missions.filter(x=>x.employee_id===id).map(m=>({
        title:m.title+(m.personal_initiative?' (initiative personnelle)':''),location:m.location,begin:time(m.started_at),finish:time(m.completed_at),from:day(m.started_at || m.planned_start),
        back:m.returned_at?'Déclaré le '+day(m.returned_at).split('-').reverse().join('/')+' à '+time(m.returned_at):m.return_expected==null?'À vérifier':!m.return_expected?'Non prévu':m.status==='completed'?'Non confirmé':'Prévu',
        report:m.report_submitted_at?'Remis le '+day(m.report_submitted_at).split('-').reverse().join('/'):m.return_expected==null?'À vérifier':m.status==='completed'?'Non remis':'En cours',
        to:day(m.completed_at || (m.status==='in_progress'?today:m.planned_end || m.started_at || m.planned_start))
      }))
      const sites = links.filter(x=>x.employee_id===id)
      const shift = shifts.some(x=>x.id===person.work_schedule_id)
      let present=0, late=0, minutes=0, absent=0, approved=0, missionDays=0, missionOnly=0, unknown=0
      for (const d=new Date(start>since?start:since);day(d)<=end;d.setUTCDate(d.getUTCDate()+1)) {
        const date = day(d)
        const records = entries.filter(x=>x.attendance_date===date)
        const valid = records.filter(x=>x.check_in && !['rejected','pending','invalid'].includes(x.validation_status || ''))
        const delay = Math.max(0,...valid.map(x=>x.late_minutes || 0))
        const leave = leaves.find(x=>x.start_date<=date && x.end_date>=date)
        const activeTrips = trips.filter(x=>x.from<=date && x.to>=date)
        const titles = activeTrips.map(x=>x.title)
        const mission = titles.length>0 || leave?.type==='mission'
        if (mission) missionDays++
        const schedule = plans.filter(x=>x.day_of_week===d.getUTCDay() &&
          (x.site_id===person.site_id || sites.some(s=>s.site_id===x.site_id && day(s.assigned_at)<=date)))
        let status:string
        if (valid.length) {
          present++
          minutes+=delay
          const delayed = delay>0 || valid.some(x=>x.validation_status==='late')
          if (delayed) late++
          status=delayed?'Présent en retard':'Présent'
        } else if (mission) { missionOnly++; status='Mission' }
        else if (records.some(x=>x.validation_status==='pending')) status='En attente de validation'
        else if (!shift && !schedule.length) { unknown++; status='Horaire inconnu' }
        else if (!shift && !schedule.some(x=>x.is_working_day)) status='Repos'
        else if (leave) { approved++; status='Absence approuvée' }
        else if (date===today) status='Journée en cours'
        else { absent++; status='Absence estimée' }
        details.push([name,date,status,valid.map(x=>time(x.check_in)).join(', '),valid.map(x=>time(x.check_out)).join(', '),
          delay,titles.join(', ') || (mission?'Mission':''),leave?reasons[leave.type]:'',id,
          Number(shift || schedule.some(x=>x.is_working_day)),
          activeTrips.map(x=>[x.location || 'Lieu non précisé',x.title,
            (date===x.from?x.begin || 'Début inconnu':'Suite')+' – '+(date===x.to?x.finish || 'Fin non saisie':'suite')].join(' / ')).join('\n'),
          '',activeTrips.map(x=>x.back).join('\n'),activeTrips.map(x=>x.report).join('\n')])
      }
      const total = present+missionOnly+absent
      summary.push([name,present,late,minutes,absent,approved,missionDays,total,total?(present-late+missionOnly)/total:'—',unknown,id])
    }
  }
  if (!summary.length) throw new Error('Aucun salarié actif sur cette période.')
  return { summary, details, submissions }
}

export async function exportAttendance(structure:string,personal:string|null,start:string,end:string,today:string,structureName:string) {
  const data = await buildReport(structure,personal,start,end,today)
  const response = await fetch('/pwa-192x192.png')
  const logo = response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined
  const pdf = renderAttendance(data, start, end, today, structureName, !!personal, logo)
  pdf.save('Sygopia-pointage-'+(personal?'personnel':'equipe')+'-'+start+'_'+end+'.pdf')
}
