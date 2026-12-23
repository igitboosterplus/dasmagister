import { useState } from 'react'
import { Download } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { day, period } from './attendanceDates'

export default function AttendanceExport() {
  const { role, profile } = useAuth()
  const today = day(new Date())
  const [preset, setPreset] = useState('month')
  const [[start,end], setDates] = useState(() => period('month',today))
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const team = role === 'admin' && window.location.pathname !== '/reports/employer'
  if (!profile?.structure_id || !role) return null
  const invalid = !start || !end || start > end || end > today

  async function download() {
    if (!profile?.structure_id || invalid || busy) return
    setBusy(true)
    setError('')
    try {
      const { exportAttendance } = await import('./exportAttendance')
      await exportAttendance(profile.structure_id, team ? null : profile.id, start, end, today, profile.structure_name || "Sygopia")
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Téléchargement impossible. Vérifiez votre connexion et réessayez.')
    } finally { setBusy(false) }
  }

  return <section className="rounded-xl border bg-card p-5 shadow-sm space-y-3">
    <h2 className="font-semibold text-lg">{team ? 'Pointage du personnel' : 'Mon rapport de pointage'}</h2>
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <label className="grow">Période
        <select className="block mt-1 w-full rounded-md border bg-background h-10 px-3" value={preset}
          onChange={e => {
            setPreset(e.target.value)
            if (e.target.value !== 'custom') setDates(period(e.target.value,today))
          }}>
          <option value="week">Cette semaine</option>
          <option value="month">Ce mois</option>
          <option value="previous">Le mois dernier</option>
          <option value="custom">Dates personnalisées</option>
        </select>
      </label>
      <label>Du<Input className="mt-1" type="date" max={today} value={start}
        onChange={e => { setPreset('custom'); setDates([e.target.value,end]) }} /></label>
      <label>Au<Input className="mt-1" type="date" max={today} value={end}
        onChange={e => { setPreset('custom'); setDates([start,e.target.value]) }} /></label>
      <Button type="button" disabled={busy || invalid} onClick={download}>
        <Download className="mr-2 h-4 w-4"/>{busy ? 'Préparation…' : 'Télécharger en PDF'}
      </Button>
    </div>
    <p className="text-xs text-muted-foreground">Synthèse et détail quotidien, dates incluses. La régularité mesure les jours à l’heure ou en mission parmi les jours comptabilisés. Les absences sont estimées selon les horaires actuels.</p>
    {(invalid || error) && <p role="alert" className="text-sm text-destructive">{invalid ? 'Choisissez une période valide se terminant au plus tard aujourd’hui.' : error}</p>}
  </section>
}
