import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ui/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  RotateCcw,
  User,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';

interface DirectRegularizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  structureId?: string;
  preselectedRow?: {
    id?: string;
    employee_id?: string;
    site_id?: string | null;
    attendance_date?: string;
    check_in?: string | null;
    check_out?: string | null;
    employee?: {
      id?: string;
      first_name?: string;
      last_name?: string;
    } | null;
  } | null;
}

interface StructureEmployee {
  id: string;
  first_name: string;
  last_name: string;
  positions?: { name: string } | null;
}

interface StructureSite {
  id: string;
  name: string;
}

export function DirectRegularizationModal({
  isOpen,
  onClose,
  onSuccess,
  structureId,
  preselectedRow,
}: DirectRegularizationModalProps) {
  const { profile, isRhManager } = useAuth();
  const { toast } = useToast();

  const [employees, setEmployees] = useState<StructureEmployee[]>([]);
  const [sites, setSites] = useState<StructureSite[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(false);

  // Form states
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [selectedDate, setSelectedDate] = useState<string>(
    format(new Date(), 'yyyy-MM-dd')
  );
  const [selectedSiteId, setSelectedSiteId] = useState<string>('');
  const [existingAttendance, setExistingAttendance] = useState<{
    id: string;
    check_in: string | null;
    check_out: string | null;
    site_id: string | null;
  } | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);

  // Correction values
  const [modifyArrival, setModifyArrival] = useState(true);
  const [modifyDeparture, setModifyDeparture] = useState(true);
  const [resetCheckOut, setResetCheckOut] = useState(false);
  const [arrivalTime, setArrivalTime] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [departureNextDay, setDepartureNextDay] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showConfirmStep, setShowConfirmStep] = useState(false);

  // Load structure employees and sites
  useEffect(() => {
    if (!isOpen || !structureId) return;

    const loadData = async () => {
      try {
        setLoadingInitial(true);

        const [empRes, sitesRes] = await Promise.all([
          supabase
            .from('employees')
            .select(`
              id,
              first_name,
              last_name,
              positions (name),
              employee_roles (role)
            `)
            .eq('structure_id', structureId)
            .eq('is_active', true)
            .eq('account_status', 'active')
            .order('first_name', { ascending: true }),
          supabase
            .from('sites')
            .select('id, name')
            .eq('structure_id', structureId)
            .eq('is_active', true)
            .order('name', { ascending: true }),
        ]);

        if (empRes.data) {
          // Exclude self (no self-regularization)
          let filtered = empRes.data.filter((e) => e.id !== profile?.id);

          // If current user is RH Responsable, exclude managers
          if (isRhManager) {
            filtered = filtered.filter((e: any) => {
              const roles = e.employee_roles || [];
              const isManager = roles.some((r: any) => r.role === 'manager');
              return !isManager;
            });
          }

          setEmployees(filtered as unknown as StructureEmployee[]);
        }

        if (sitesRes.data) {
          setSites(sitesRes.data);
        }
      } catch (err) {
        console.error('Erreur chargement données régularisation:', err);
      } finally {
        setLoadingInitial(false);
      }
    };

    loadData();
  }, [isOpen, structureId, profile?.id, isRhManager]);

  // Handle preselectedRow
  useEffect(() => {
    if (!isOpen) {
      // Reset form
      setShowConfirmStep(false);
      setResetCheckOut(false);
      setReason('');
      setArrivalTime('');
      setDepartureTime('');
      setDepartureNextDay(false);
      return;
    }

    if (preselectedRow) {
      setResetCheckOut(false);
      if (preselectedRow.employee_id) {
        setSelectedEmployeeId(preselectedRow.employee_id);
      }
      if (preselectedRow.attendance_date) {
        setSelectedDate(preselectedRow.attendance_date);
      }
      if (preselectedRow.site_id) {
        setSelectedSiteId(preselectedRow.site_id);
      }
      if (preselectedRow.check_in) {
        const inDate = parseISO(preselectedRow.check_in);
        setArrivalTime(format(inDate, 'HH:mm'));
      }
      if (preselectedRow.check_out) {
        const outDate = parseISO(preselectedRow.check_out);
        setDepartureTime(format(outDate, 'HH:mm'));
      }
    } else {
      setSelectedEmployeeId('');
      setSelectedDate(format(new Date(), 'yyyy-MM-dd'));
      setSelectedSiteId('');
      setArrivalTime('');
      setDepartureTime('');
    }
  }, [isOpen, preselectedRow]);

  // Check existing attendance whenever employee or date changes
  useEffect(() => {
    if (!selectedEmployeeId || !selectedDate) {
      setExistingAttendance(null);
      return;
    }

    const checkExisting = async () => {
      try {
        setLoadingExisting(true);
        const { data, error } = await supabase
          .from('attendances')
          .select('id, check_in, check_out, site_id')
          .eq('employee_id', selectedEmployeeId)
          .eq('attendance_date', selectedDate)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error) throw error;

        if (data) {
          setExistingAttendance(data);
          if (data.site_id && !selectedSiteId) {
            setSelectedSiteId(data.site_id);
          }
          if (data.check_in && !arrivalTime) {
            setArrivalTime(format(parseISO(data.check_in), 'HH:mm'));
          }
          if (data.check_out && !departureTime) {
            setDepartureTime(format(parseISO(data.check_out), 'HH:mm'));
          }
        } else {
          setExistingAttendance(null);
        }
      } catch (err) {
        console.error('Erreur vérification pointage existant:', err);
      } finally {
        setLoadingExisting(false);
      }
    };

    checkExisting();
  }, [selectedEmployeeId, selectedDate]);

  // Helpers to format ISO timestamps
  const computedCheckIn = useMemo(() => {
    if (!modifyArrival || !arrivalTime) return null;
    return new Date(`${selectedDate}T${arrivalTime}:00`).toISOString();
  }, [modifyArrival, arrivalTime, selectedDate]);

  const computedCheckOut = useMemo(() => {
    if (!modifyDeparture || !departureTime) return null;
    const baseDate = new Date(`${selectedDate}T${departureTime}:00`);
    if (departureNextDay) {
      baseDate.setDate(baseDate.getDate() + 1);
    }
    return baseDate.toISOString();
  }, [modifyDeparture, departureTime, selectedDate, departureNextDay]);

  const handleValidatePreflight = () => {
    if (!selectedEmployeeId) {
      toast({
        title: 'Employé requis',
        description: 'Veuillez sélectionner un employé.',
        variant: 'destructive',
      });
      return;
    }

    if (!selectedDate) {
      toast({
        title: 'Date requise',
        description: 'Veuillez choisir une date.',
        variant: 'destructive',
      });
      return;
    }

    if (resetCheckOut) {
      if (!existingAttendance?.check_in && (!modifyArrival || !arrivalTime)) {
        toast({
          title: 'Arrivée requise',
          description: 'Impossible de réinitialiser le départ s’il n’existe aucun pointage d’arrivée pour cette journée.',
          variant: 'destructive',
        });
        return;
      }

      if (!reason || reason.trim().length < 5) {
        toast({
          title: 'Motif obligatoire',
          description: 'Veuillez préciser la raison de la réinitialisation du départ (au moins 5 caractères).',
          variant: 'destructive',
        });
        return;
      }

      setShowConfirmStep(true);
      return;
    }

    if (!modifyArrival && !modifyDeparture) {
      toast({
        title: 'Sélectionnez une heure',
        description: 'Veuillez cocher au moins l’arrivée ou le départ à corriger.',
        variant: 'destructive',
      });
      return;
    }

    if (modifyArrival && !arrivalTime) {
      toast({
        title: 'Heure d’arrivée manquante',
        description: 'Veuillez renseigner une heure d’arrivée valide.',
        variant: 'destructive',
      });
      return;
    }

    if (modifyDeparture && !departureTime) {
      toast({
        title: 'Heure de départ manquante',
        description: 'Veuillez renseigner une heure de départ valide.',
        variant: 'destructive',
      });
      return;
    }

    if (
      computedCheckIn &&
      computedCheckOut &&
      new Date(computedCheckOut) < new Date(computedCheckIn)
    ) {
      toast({
        title: 'Plage horaire invalide',
        description: 'L’heure de départ doit être postérieure à l’arrivée (cochez J+1 si horaire de nuit).',
        variant: 'destructive',
      });
      return;
    }

    if (!reason || reason.trim().length < 5) {
      toast({
        title: 'Motif obligatoire',
        description: 'Veuillez détailler le motif de la régularisation (au moins 5 caractères).',
        variant: 'destructive',
      });
      return;
    }

    setShowConfirmStep(true);
  };

  const handleExecuteRegularization = async () => {
    try {
      setSubmitting(true);

      const targetSite =
        selectedSiteId ||
        existingAttendance?.site_id ||
        (sites.length > 0 ? sites[0].id : null);

      const { data, error } = await supabase.rpc(
        'direct_manager_regularize_attendance',
        {
          p_employee_id: selectedEmployeeId,
          p_attendance_date: selectedDate,
          p_site_id: targetSite,
          p_check_in: modifyArrival && arrivalTime ? computedCheckIn : null,
          p_check_out: resetCheckOut ? null : (modifyDeparture && departureTime ? computedCheckOut : null),
          p_reason: reason.trim(),
          p_reset_check_out: resetCheckOut,
        }
      );

      if (error) throw error;

      toast({
        title: 'Pointage régularisé avec succès',
        description: `La présence a été mise à jour et enregistrée dans l'historique d'audit.`,
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Erreur régularisation directe:', err);
      toast({
        title: 'Échec de la régularisation',
        description: err?.message || 'Une erreur est survenue lors du traitement.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const selectedEmployeeName = useMemo(() => {
    const emp = employees.find((e) => e.id === selectedEmployeeId);
    if (!emp) return 'Employé sélectionné';
    return `${emp.first_name} ${emp.last_name}`;
  }, [employees, selectedEmployeeId]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <Clock className="h-6 w-6 text-primary" />
            Régularisation directe du pointage
          </DialogTitle>
          <DialogDescription>
            Ajustez directement les heures d’arrivée et de sortie d’un employé de votre structure avec traçabilité complète.
          </DialogDescription>
        </DialogHeader>

        {loadingInitial ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p>Chargement des employés...</p>
          </div>
        ) : !showConfirmStep ? (
          <div className="space-y-5 py-2">
            {/* 1. Sélection employé & date */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 font-medium">
                  <User className="h-4 w-4 text-primary" />
                  Employé concerné *
                </Label>
                <Select
                  value={selectedEmployeeId}
                  onValueChange={setSelectedEmployeeId}
                  disabled={!!preselectedRow?.employee_id}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Sélectionnez un employé" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((emp) => (
                      <SelectItem key={emp.id} value={emp.id}>
                        {emp.first_name} {emp.last_name}
                        {emp.positions?.name && (
                          <span className="text-xs text-muted-foreground ml-2">
                            ({emp.positions.name})
                          </span>
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 font-medium">
                  <Calendar className="h-4 w-4 text-primary" />
                  Date du pointage *
                </Label>
                <Input
                  type="date"
                  value={selectedDate}
                  max={format(new Date(), 'yyyy-MM-dd')}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  disabled={!!preselectedRow?.attendance_date}
                />
              </div>
            </div>

            {/* Site */}
            {sites.length > 0 && (
              <div className="space-y-2">
                <Label className="flex items-center gap-1.5 font-medium">
                  <MapPin className="h-4 w-4 text-primary" />
                  Site d'affectation
                </Label>
                <Select value={selectedSiteId} onValueChange={setSelectedSiteId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Sélectionnez un site (optionnel)" />
                  </SelectTrigger>
                  <SelectContent>
                    {sites.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Statut existant */}
            {loadingExisting ? (
              <div className="p-3 rounded-lg bg-muted/40 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Vérification du pointage existant...
              </div>
            ) : existingAttendance ? (
              <div className="p-3.5 rounded-lg border border-blue-200 bg-blue-50/70 text-blue-900 text-sm">
                <div className="font-semibold flex items-center gap-1.5 mb-1 text-blue-950">
                  <Clock className="h-4 w-4 text-blue-700" />
                  Pointage actuellement enregistré :
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    Arrivée :{' '}
                    <span className="font-medium text-slate-800">
                      {existingAttendance.check_in
                        ? format(parseISO(existingAttendance.check_in), 'HH:mm')
                        : 'Non pointée'}
                    </span>
                  </div>
                  <div>
                    Départ :{' '}
                    <span className="font-medium text-slate-800">
                      {existingAttendance.check_out
                        ? format(parseISO(existingAttendance.check_out), 'HH:mm')
                        : 'Non pointé'}
                    </span>
                  </div>
                </div>
              </div>
            ) : selectedEmployeeId && (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-sm flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                <div>
                  <span className="font-semibold">Aucun pointage existant pour cette date.</span>
                  <p className="text-xs text-amber-800 mt-0.5">
                    Cette action créera un nouvel enregistrement de présence régularisé dans le système.
                  </p>
                </div>
              </div>
            )}

            {/* Option Annulation / Réinitialisation du départ */}
            {existingAttendance?.check_out && (
              <div
                className={`p-3.5 rounded-lg border transition-all ${
                  resetCheckOut
                    ? 'border-amber-400 bg-amber-50/90 text-amber-950 shadow-sm'
                    : 'border-slate-200 bg-slate-50/80 text-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="reset-checkout-checkbox"
                      className="font-semibold text-sm flex items-center gap-1.5 cursor-pointer text-amber-900"
                    >
                      <RotateCcw className="h-4 w-4 text-amber-600" />
                      Réinitialiser le départ (remettre à null)
                    </label>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Cochez cette case si l’employé a pointé son départ prématurément ou par erreur. L’heure de départ sera effacée et le pointage redeviendra en cours, lui permettant de <strong>marquer à nouveau son départ sur son application</strong>.
                    </p>
                  </div>
                  <input
                    id="reset-checkout-checkbox"
                    type="checkbox"
                    checked={resetCheckOut}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setResetCheckOut(checked);
                      if (checked) {
                        setModifyDeparture(false);
                        setDepartureTime('');
                      }
                    }}
                    className="h-5 w-5 rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer mt-0.5"
                  />
                </div>
              </div>
            )}

            {/* 2. Sélection des heures */}
            <div className="border rounded-lg p-4 bg-slate-50/60 space-y-4">
              <div className="font-semibold text-sm text-slate-800 flex items-center justify-between">
                <span>Horaires à corriger</span>
                <span className="text-xs font-normal text-muted-foreground">
                  (Format 24h)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Arrivée */}
                <div className="space-y-2 p-3 bg-white rounded border shadow-sm">
                  <div className="flex items-center justify-between">
                    <Label className="font-medium text-xs">Heure d'arrivée</Label>
                    <label className="text-xs flex items-center gap-1 cursor-pointer text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={modifyArrival}
                        onChange={(e) => setModifyArrival(e.target.checked)}
                        className="rounded"
                      />
                      Corriger
                    </label>
                  </div>
                  <Input
                    type="time"
                    value={arrivalTime}
                    onChange={(e) => setArrivalTime(e.target.value)}
                    disabled={!modifyArrival}
                    className="font-mono text-base"
                  />
                </div>

                {/* Départ */}
                <div className={`space-y-2 p-3 bg-white rounded border shadow-sm ${resetCheckOut ? 'opacity-60 bg-slate-50' : ''}`}>
                  <div className="flex items-center justify-between">
                    <Label className="font-medium text-xs">Heure de sortie</Label>
                    <label className="text-xs flex items-center gap-1 cursor-pointer text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={modifyDeparture && !resetCheckOut}
                        disabled={resetCheckOut}
                        onChange={(e) => setModifyDeparture(e.target.checked)}
                        className="rounded"
                      />
                      Corriger
                    </label>
                  </div>
                  <Input
                    type="time"
                    value={resetCheckOut ? '' : departureTime}
                    placeholder={resetCheckOut ? 'Départ remis à null' : undefined}
                    onChange={(e) => setDepartureTime(e.target.value)}
                    disabled={!modifyDeparture || resetCheckOut}
                    className="font-mono text-base"
                  />
                  {resetCheckOut ? (
                    <p className="text-xs font-semibold text-amber-700 flex items-center gap-1 pt-1">
                      <RotateCcw className="h-3 w-3" />
                      Départ effacé (remis à NULL pour permettre à l'employé de repointer).
                    </p>
                  ) : modifyDeparture && (
                    <label className="flex items-center gap-1.5 text-xs text-indigo-700 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={departureNextDay}
                        onChange={(e) => setDepartureNextDay(e.target.checked)}
                        className="rounded"
                      />
                      Sortie le lendemain (horaire de nuit J+1)
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Motif obligatoire */}
            <div className="space-y-2">
              <Label className="font-medium flex items-center justify-between">
                <span>Motif de la régularisation *</span>
                <span className="text-xs font-normal text-muted-foreground">
                  Obligatoire (min. 5 caractères)
                </span>
              </Label>
              <Textarea
                placeholder="Ex : Oubli de pointage au départ, problème de réseau / GPS constaté, autorisation hiérarchique..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                className="resize-none"
              />
            </div>
          </div>
        ) : (
          /* Confirmation avant application */
          <div className="space-y-4 py-3">
            <div className="p-4 rounded-lg bg-amber-50/80 border border-amber-200 text-amber-950 space-y-2">
              <div className="font-semibold flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                Confirmation de régularisation
              </div>
              <p className="text-xs leading-relaxed text-amber-900">
                Vous êtes sur le point d'appliquer une régularisation administrative pour{' '}
                <strong className="font-bold">{selectedEmployeeName}</strong> pour la journée du{' '}
                <strong className="font-bold">
                  {format(new Date(selectedDate), 'dd/MM/yyyy')}
                </strong>
                . Cette action est irréversible et sera enregistrée de manière immuable dans l’historique d’audit.
              </p>
            </div>

            <div className="border rounded-lg p-4 bg-slate-50 space-y-3">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Comparatif Avant / Après
              </div>

              <div className="grid grid-cols-2 gap-4 text-sm">
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Valeurs initiales :</div>
                  <div className="font-mono text-slate-700">
                    Arrivée :{' '}
                    {existingAttendance?.check_in
                      ? format(parseISO(existingAttendance.check_in), 'HH:mm')
                      : '—'}
                  </div>
                  <div className="font-mono text-slate-700">
                    Départ :{' '}
                    {existingAttendance?.check_out
                      ? format(parseISO(existingAttendance.check_out), 'HH:mm')
                      : '—'}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs text-green-700 font-semibold flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Valeurs régularisées :
                  </div>
                  <div className="font-mono font-bold text-green-900">
                    Arrivée : {modifyArrival && arrivalTime ? arrivalTime : 'Inchangée'}
                  </div>
                  <div className="font-mono font-bold">
                    Départ :{' '}
                    {resetCheckOut ? (
                      <span className="text-amber-700 font-bold inline-flex items-center gap-1">
                        <RotateCcw className="h-3.5 w-3.5" /> Remis à NULL (Annulé — repointer permis)
                      </span>
                    ) : modifyDeparture && departureTime ? (
                      <span className="text-green-900">
                        {`${departureTime}${departureNextDay ? ' (J+1)' : ''}`}
                      </span>
                    ) : (
                      <span className="text-slate-600">Inchangé</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t text-xs">
                <span className="font-semibold text-slate-700">Motif consigné : </span>
                <span className="italic text-slate-600">{reason}</span>
              </div>
            </div>
          </div>
        )}

        <DialogFooter className="flex items-center justify-between gap-2 pt-2">
          {!showConfirmStep ? (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                Annuler
              </Button>
              <Button
                type="button"
                onClick={handleValidatePreflight}
                disabled={loadingInitial || !selectedEmployeeId}
                className="gap-1.5"
              >
                Aperçu et confirmation
                <ArrowRight className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowConfirmStep(false)}
                disabled={submitting}
              >
                Retour
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={handleExecuteRegularization}
                disabled={submitting}
                className="bg-green-700 hover:bg-green-800 text-white gap-2"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Confirmer la régularisation
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

