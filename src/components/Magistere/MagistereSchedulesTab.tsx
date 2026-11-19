import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Clock,
  PlusCircle,
  Pencil,
  Trash2,
  Users,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sun,
  Moon,
  Sunset,
  Sparkles,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

export interface WorkSchedule {
  id: string;
  structure_id: string;
  name: string;
  code: string | null;
  work_start: string;
  work_end: string;
  grace_period_minutes: number;
  color: string | null;
  description: string | null;
  is_active: boolean;
  created_at?: string;
}

interface EmployeeItem {
  id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  position_name: string | null;
  work_schedule_id: string | null;
}

const DEFAULT_COLOR_CLASSES: Record<string, { bg: string; text: string; border: string; icon: any }> = {
  blue: {
    bg: 'bg-blue-500/10 dark:bg-blue-500/20',
    text: 'text-blue-700 dark:text-blue-300',
    border: 'border-blue-500/30',
    icon: Sun,
  },
  amber: {
    bg: 'bg-amber-500/10 dark:bg-amber-500/20',
    text: 'text-amber-700 dark:text-amber-300',
    border: 'border-amber-500/30',
    icon: Sunset,
  },
  purple: {
    bg: 'bg-purple-500/10 dark:bg-purple-500/20',
    text: 'text-purple-700 dark:text-purple-300',
    border: 'border-purple-500/30',
    icon: Moon,
  },
  emerald: {
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/20',
    text: 'text-emerald-700 dark:text-emerald-300',
    border: 'border-emerald-500/30',
    icon: Sparkles,
  },
};

export function MagistereSchedulesTab({ structureId }: { structureId: string }) {
  const { toast } = useToast();
  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingEmpId, setUpdatingEmpId] = useState<string | null>(null);

  // Recherche & Filtres
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedScheduleFilter, setSelectedScheduleFilter] = useState<string>('all');

  // Modale création/édition de plage horaire
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<WorkSchedule | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    code: '',
    work_start: '06:00',
    work_end: '14:00',
    grace_period_minutes: 15,
    color: 'blue',
    description: '',
  });
  const [savingSchedule, setSavingSchedule] = useState(false);

  // Chargement des données
  const fetchData = async () => {
    if (!structureId) return;
    try {
      setLoading(true);

      // 1. Charger les 3 types d'horaires
      const { data: schedData, error: schedErr } = await (supabase as any)
        .from('magistere_work_schedules')
        .select('*')
        .eq('structure_id', structureId)
        .eq('is_active', true)
        .order('work_start', { ascending: true });

      if (schedErr) {
        console.warn('magistere_work_schedules table query:', schedErr);
      }

      const activeSchedules: WorkSchedule[] = schedData || [];
      setSchedules(activeSchedules);

      // 2. Charger les employés de Magistère
      const { data: empData, error: empErr } = await supabase
        .from('employees')
        .select(`
          id,
          first_name,
          last_name,
          phone,
          work_schedule_id,
          positions (
            name
          )
        `)
        .eq('structure_id', structureId)
        .eq('is_active', true)
        .order('first_name', { ascending: true });

      if (empErr) {
        console.error('Erreur chargement employés Magistère:', empErr);
      } else {
        const mappedEmps: EmployeeItem[] = (empData || []).map((e: any) => ({
          id: e.id,
          first_name: e.first_name,
          last_name: e.last_name,
          phone: e.phone,
          work_schedule_id: e.work_schedule_id || null,
          position_name: Array.isArray(e.positions) ? e.positions[0]?.name : e.positions?.name || 'Employé',
        }));
        setEmployees(mappedEmps);
      }
    } catch (error) {
      console.error('Erreur chargement horaires Magistère:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [structureId]);

  // Écoute en temps réel des changements d'horaires et d'employés
  useEffect(() => {
    if (!structureId) return;

    const channel = supabase
      .channel(`magistere-schedules-${structureId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'magistere_work_schedules', filter: `structure_id=eq.${structureId}` },
        () => fetchData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'employees', filter: `structure_id=eq.${structureId}` },
        () => fetchData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [structureId]);

  // Ouvrir dialog de création
  const handleOpenCreate = () => {
    if (schedules.length >= 3) {
      toast({
        title: 'Limite atteinte',
        description: 'La structure Magistère gère au maximum 3 types d’horaires (shifts). Vous pouvez modifier les plages existantes.',
        variant: 'destructive',
      });
      return;
    }

    setEditingSchedule(null);
    setFormData({
      name: `Shift ${schedules.length === 0 ? 'Matin' : schedules.length === 1 ? 'Soir' : 'Nuit'}`,
      code: schedules.length === 0 ? 'MATIN' : schedules.length === 1 ? 'SOIR' : 'NUIT',
      work_start: schedules.length === 0 ? '06:00' : schedules.length === 1 ? '14:00' : '22:00',
      work_end: schedules.length === 0 ? '14:00' : schedules.length === 1 ? '22:00' : '06:00',
      grace_period_minutes: 15,
      color: schedules.length === 0 ? 'blue' : schedules.length === 1 ? 'amber' : 'purple',
      description: '',
    });
    setDialogOpen(true);
  };

  // Ouvrir dialog d'édition
  const handleOpenEdit = (sched: WorkSchedule) => {
    setEditingSchedule(sched);
    setFormData({
      name: sched.name,
      code: sched.code || '',
      work_start: sched.work_start.slice(0, 5),
      work_end: sched.work_end.slice(0, 5),
      grace_period_minutes: sched.grace_period_minutes || 15,
      color: sched.color || 'blue',
      description: sched.description || '',
    });
    setDialogOpen(true);
  };

  // Enregistrer ou modifier un type d'horaire
  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.work_start || !formData.work_end) {
      toast({
        title: 'Champs incomplets',
        description: 'Veuillez saisir un nom et des heures valides.',
        variant: 'destructive',
      });
      return;
    }

    try {
      setSavingSchedule(true);

      if (editingSchedule) {
        // Mise à jour
        const { error } = await (supabase as any)
          .from('magistere_work_schedules')
          .update({
            name: formData.name.trim(),
            code: formData.code.trim().toUpperCase() || null,
            work_start: formData.work_start,
            work_end: formData.work_end,
            grace_period_minutes: Number(formData.grace_period_minutes) || 0,
            color: formData.color,
            description: formData.description.trim() || null,
            updated_at: new Date().toISOString(),
          })
          .eq('id', editingSchedule.id);

        if (error) throw error;

        toast({
          title: 'Plage horaire mise à jour',
          description: `La plage « ${formData.name} » a été modifiée avec succès.`,
        });
      } else {
        // Création
        const { error } = await (supabase as any)
          .from('magistere_work_schedules')
          .insert({
            structure_id: structureId,
            name: formData.name.trim(),
            code: formData.code.trim().toUpperCase() || null,
            work_start: formData.work_start,
            work_end: formData.work_end,
            grace_period_minutes: Number(formData.grace_period_minutes) || 0,
            color: formData.color,
            description: formData.description.trim() || null,
            is_active: true,
          });

        if (error) throw error;

        toast({
          title: 'Nouvelle plage horaire créée',
          description: `La plage « ${formData.name} » (${formData.work_start} - ${formData.work_end}) a été ajoutée.`,
        });
      }

      setDialogOpen(false);
      await fetchData();
    } catch (error: any) {
      console.error('Erreur sauvegarde horaire:', error);
      toast({
        title: 'Erreur',
        description: error.message || 'Impossible d’enregistrer la plage horaire.',
        variant: 'destructive',
      });
    } finally {
      setSavingSchedule(false);
    }
  };

  // Supprimer un type d'horaire
  const handleDeleteSchedule = async (id: string, name: string) => {
    if (!window.confirm(`Êtes-vous sûr de vouloir supprimer la plage « ${name} » ? Les collaborateurs assignés n'auront plus de plage assignée.`)) {
      return;
    }

    try {
      const { error } = await (supabase as any)
        .from('magistere_work_schedules')
        .delete()
        .eq('id', id);

      if (error) throw error;

      toast({
        title: 'Plage horaire supprimée',
        description: `La plage « ${name} » a été retirée.`,
      });
      await fetchData();
    } catch (error: any) {
      console.error('Erreur suppression horaire:', error);
      toast({
        title: 'Erreur de suppression',
        description: error.message || 'Impossible de supprimer cette plage.',
        variant: 'destructive',
      });
    }
  };

  // Attribuer ou changer la plage horaire d'un collaborateur
  const handleAssignSchedule = async (employeeId: string, scheduleId: string | null) => {
    try {
      setUpdatingEmpId(employeeId);

      // Essayer d'abord la RPC dédiée assign_employee_schedule
      const { error: rpcErr } = await (supabase as any).rpc('assign_employee_schedule', {
        p_employee_id: employeeId,
        p_work_schedule_id: scheduleId,
      });

      if (rpcErr) {
        // Repli sur mise à jour directe dans employees
        const { error: updateErr } = await (supabase as any)
          .from('employees')
          .update({
            work_schedule_id: scheduleId,
            updated_at: new Date().toISOString(),
          })
          .eq('id', employeeId);

        if (updateErr) throw updateErr;
      }

      // Mise à jour de l'état local immédiat
      setEmployees((prev) =>
        prev.map((emp) => (emp.id === employeeId ? { ...emp, work_schedule_id: scheduleId } : emp))
      );

      const assignedSched = schedules.find((s) => s.id === scheduleId);
      const targetEmp = employees.find((e) => e.id === employeeId);

      toast({
        title: 'Plage horaire mise à jour',
        description: assignedSched
          ? `L'horaire « ${assignedSched.name} » (${assignedSched.work_start.slice(0, 5)} - ${assignedSched.work_end.slice(0, 5)}) a été assigné à ${targetEmp?.first_name} ${targetEmp?.last_name}.`
          : `L'horaire a été retiré pour ${targetEmp?.first_name} ${targetEmp?.last_name}.`,
      });
    } catch (error: any) {
      console.error('Erreur attribution horaire:', error);
      toast({
        title: 'Erreur d’attribution',
        description: error.message || 'Impossible de modifier la plage horaire.',
        variant: 'destructive',
      });
    } finally {
      setUpdatingEmpId(null);
    }
  };

  // Statistiques de répartition
  const countsPerSchedule = useMemo(() => {
    const counts: Record<string, number> = { unassigned: 0 };
    schedules.forEach((s) => {
      counts[s.id] = 0;
    });

    employees.forEach((emp) => {
      if (emp.work_schedule_id && counts[emp.work_schedule_id] !== undefined) {
        counts[emp.work_schedule_id] += 1;
      } else {
        counts.unassigned += 1;
      }
    });

    return counts;
  }, [schedules, employees]);

  // Filtrage des collaborateurs
  const filteredEmployees = useMemo(() => {
    return employees.filter((emp) => {
      const matchSearch =
        `${emp.first_name} ${emp.last_name} ${emp.position_name || ''} ${emp.phone || ''}`
          .toLowerCase()
          .includes(searchQuery.toLowerCase());

      const matchSchedule =
        selectedScheduleFilter === 'all'
          ? true
          : selectedScheduleFilter === 'unassigned'
          ? !emp.work_schedule_id
          : emp.work_schedule_id === selectedScheduleFilter;

      return matchSearch && matchSchedule;
    });
  }, [employees, searchQuery, selectedScheduleFilter]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12 gap-3 text-muted-foreground">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <p className="text-sm">Chargement des plages horaires de Magistère...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fade-in">
      {/* SECTION 1 : LES 3 TYPES D'HORAIRES (SHIFTS) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold font-display text-foreground">
                Les 3 Types d'Horaires (Shifts Magistère)
              </h2>
              <Badge variant="outline" className="text-xs bg-primary/10 text-primary border-primary/20 font-semibold">
                {schedules.length}/3 configurés
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Horaires opérationnels standards appliqués aux agents terrain et postes de surveillance.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={fetchData}
              className="text-xs h-9 gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualiser
            </Button>

            {schedules.length < 3 && (
              <Button
                size="sm"
                onClick={handleOpenCreate}
                className="bg-primary hover:bg-primary/90 text-primary-foreground text-xs h-9 gap-1.5 shadow-sm"
              >
                <PlusCircle className="h-4 w-4" />
                Créer une plage ({3 - schedules.length} restante{3 - schedules.length > 1 ? 's' : ''})
              </Button>
            )}
          </div>
        </div>

        {/* Grille des 3 Cartes d'horaires */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {schedules.map((sched, idx) => {
            const colorMeta = DEFAULT_COLOR_CLASSES[sched.color || 'blue'] || DEFAULT_COLOR_CLASSES.blue;
            const Icon = colorMeta.icon;
            const assignedCount = countsPerSchedule[sched.id] || 0;

            return (
              <Card
                key={sched.id}
                className={`border-2 ${colorMeta.border} shadow-sm transition-all hover:shadow-md relative overflow-hidden`}
              >
                <div className={`h-1.5 w-full ${colorMeta.bg.replace('/10', '').replace('/20', '')}`} />
                <CardHeader className="pb-3 pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5 text-primary" />
                      Type {idx + 1} : {sched.code || `SHIFT_${idx + 1}`}
                    </span>

                    <Badge className={`${colorMeta.bg} ${colorMeta.text} border-0 text-[11px] font-bold`}>
                      {assignedCount} agent{assignedCount > 1 ? 's' : ''}
                    </Badge>
                  </div>

                  <CardTitle className="text-xl font-bold font-display mt-1 text-foreground">
                    {sched.name}
                  </CardTitle>

                  {sched.description && (
                    <CardDescription className="text-xs line-clamp-1">
                      {sched.description}
                    </CardDescription>
                  )}
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="p-3 rounded-xl bg-muted/50 border border-border/60 flex items-center justify-between">
                    <div>
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                        Plage d'activité
                      </span>
                      <span className="text-lg font-mono font-bold text-foreground">
                        {sched.work_start.slice(0, 5)} — {sched.work_end.slice(0, 5)}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] uppercase font-semibold text-muted-foreground block">
                        Tolérance retard
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground">
                        +{sched.grace_period_minutes} min
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/50">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleOpenEdit(sched)}
                      className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Modifier
                    </Button>

                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeleteSchedule(sched.id, sched.name)}
                      className="h-8 text-xs text-destructive hover:bg-destructive/10 gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Supprimer
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}

          {schedules.length === 0 && (
            <div className="col-span-full p-8 rounded-2xl border-2 border-dashed border-border text-center bg-card">
              <Clock className="h-10 w-10 text-muted-foreground/60 mx-auto mb-3" />
              <h3 className="font-bold text-foreground">Aucune plage horaire définie</h3>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                Créez les 3 plages horaires de travail (ex: Matin, Soir, Nuit) pour pouvoir les attribuer aux collaborateurs de Magistère.
              </p>
              <Button
                size="sm"
                onClick={handleOpenCreate}
                className="mt-4 bg-primary text-primary-foreground text-xs h-9 gap-1.5"
              >
                <PlusCircle className="h-4 w-4" />
                Créer la première plage
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 2 : ATTRIBUTION DE LA PLAGE HORAIRE DES COLLABORATEURS */}
      <div className="space-y-4 pt-4 border-t border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold font-display text-foreground flex items-center gap-2">
              <Users className="h-5 w-5 text-primary" />
              Attribution des Horaires par Collaborateur
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Attribuez ou modifiez instantanément le shift de chaque agent de la structure Magistère.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground">
              {filteredEmployees.length} agent{filteredEmployees.length > 1 ? 's' : ''} affiché{filteredEmployees.length > 1 ? 's' : ''}
            </span>
          </div>
        </div>

        {/* Filtres & Recherche */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher un agent par nom ou poste..."
              className="pl-9 h-9 text-xs"
            />
          </div>

          <Select value={selectedScheduleFilter} onValueChange={setSelectedScheduleFilter}>
            <SelectTrigger className="w-full sm:w-[220px] h-9 text-xs">
              <SelectValue placeholder="Filtrer par horaire" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les horaires ({employees.length})</SelectItem>
              {schedules.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name} ({countsPerSchedule[s.id] || 0})
                </SelectItem>
              ))}
              <SelectItem value="unassigned">
                Non assigné ({countsPerSchedule.unassigned || 0})
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Tableau des agents */}
        <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/60 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border font-semibold">
                <tr>
                  <th className="py-3 px-4">Collaborateur</th>
                  <th className="py-3 px-4">Poste</th>
                  <th className="py-3 px-4">Plage Actuelle</th>
                  <th className="py-3 px-4 text-right">Attribuer / Modifier le Shift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredEmployees.map((emp) => {
                  const currentSched = schedules.find((s) => s.id === emp.work_schedule_id);
                  const isUpdating = updatingEmpId === emp.id;

                  return (
                    <tr key={emp.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4 font-medium text-foreground">
                        <div className="flex items-center gap-2.5">
                          <div className="h-8 w-8 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                            {emp.first_name[0]}{emp.last_name[0]}
                          </div>
                          <div>
                            <span className="font-semibold block text-foreground">
                              {emp.first_name} {emp.last_name}
                            </span>
                            {emp.phone && (
                              <span className="text-[11px] text-muted-foreground block font-mono">
                                {emp.phone}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-muted-foreground font-medium">
                        {emp.position_name}
                      </td>

                      <td className="py-3 px-4">
                        {currentSched ? (
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                            <Clock className="h-3 w-3" />
                            <span>{currentSched.name}</span>
                            <span className="font-mono text-[10px] opacity-80">
                              ({currentSched.work_start.slice(0, 5)} - {currentSched.work_end.slice(0, 5)})
                            </span>
                          </div>
                        ) : (
                          <Badge variant="outline" className="text-muted-foreground font-normal text-[11px]">
                            Aucun horaire assigné
                          </Badge>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2 justify-end">
                          {isUpdating && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />}

                          <Select
                            value={emp.work_schedule_id || 'none'}
                            onValueChange={(val) => handleAssignSchedule(emp.id, val === 'none' ? null : val)}
                            disabled={isUpdating}
                          >
                            <SelectTrigger className="w-[190px] h-8 text-xs">
                              <SelectValue placeholder="Sélectionner un shift" />
                            </SelectTrigger>
                            <SelectContent align="end">
                              <SelectItem value="none" className="text-xs text-muted-foreground">
                                — Aucun horaire —
                              </SelectItem>
                              {schedules.map((s) => (
                                <SelectItem key={s.id} value={s.id} className="text-xs">
                                  {s.name} ({s.work_start.slice(0, 5)} - {s.work_end.slice(0, 5)})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </td>
                    </tr>
                  );
                })}

                {filteredEmployees.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-muted-foreground">
                      Aucun collaborateur trouvé pour cette recherche.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* DIALOG DE CRÉATION / MODIFICATION DE PLAGE HORAIRE */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display">
              {editingSchedule ? 'Modifier la plage horaire' : 'Créer une plage horaire (Shift)'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configurez les heures de prise de service et de fin pour ce shift de Magistère.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveSchedule} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="sched-name" className="text-xs">
                Nom du shift <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sched-name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Ex: Shift Matin, Shift Nuit, etc."
                required
                className="h-9 text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sched-start" className="text-xs">
                  Heure de début <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="sched-start"
                  type="time"
                  value={formData.work_start}
                  onChange={(e) => setFormData({ ...formData, work_start: e.target.value })}
                  required
                  className="h-9 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sched-end" className="text-xs">
                  Heure de fin <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="sched-end"
                  type="time"
                  value={formData.work_end}
                  onChange={(e) => setFormData({ ...formData, work_end: e.target.value })}
                  required
                  className="h-9 text-xs font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sched-code" className="text-xs">
                  Code abrégé
                </Label>
                <Input
                  id="sched-code"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value })}
                  placeholder="Ex: MATIN, NUIT"
                  className="h-9 text-xs uppercase font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sched-grace" className="text-xs">
                  Tolérance retard (min)
                </Label>
                <Input
                  id="sched-grace"
                  type="number"
                  min={0}
                  max={120}
                  value={formData.grace_period_minutes}
                  onChange={(e) => setFormData({ ...formData, grace_period_minutes: Number(e.target.value) })}
                  className="h-9 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Couleur du badge</Label>
              <div className="flex items-center gap-2">
                {[
                  { key: 'blue', label: 'Bleu', class: 'bg-blue-500' },
                  { key: 'amber', label: 'Ambre', class: 'bg-amber-500' },
                  { key: 'purple', label: 'Violet', class: 'bg-purple-500' },
                  { key: 'emerald', label: 'Émeraude', class: 'bg-emerald-500' },
                ].map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setFormData({ ...formData, color: c.key })}
                    className={`h-7 px-2.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all ${
                      formData.color === c.key
                        ? 'border-primary ring-2 ring-primary/20 font-bold'
                        : 'border-border text-muted-foreground hover:border-primary/50'
                    }`}
                  >
                    <span className={`h-2.5 w-2.5 rounded-full ${c.class}`} />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sched-desc" className="text-xs">
                Description / Instructions
              </Label>
              <Textarea
                id="sched-desc"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Consignes spécifiques à cette plage horaire..."
                rows={2}
                className="text-xs resize-none"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialogOpen(false)}
                className="text-xs h-9"
              >
                Annuler
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={savingSchedule}
                className="bg-primary text-primary-foreground text-xs h-9 gap-1.5"
              >
                {savingSchedule ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Enregistrement...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {editingSchedule ? 'Mettre à jour' : 'Créer la plage'}
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

