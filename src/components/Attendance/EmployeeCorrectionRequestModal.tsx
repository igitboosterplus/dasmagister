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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  RotateCcw,
  Send,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';

interface EmployeeCorrectionRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  defaultDate?: string;
  defaultAttendanceId?: string | null;
}

export function EmployeeCorrectionRequestModal({
  isOpen,
  onClose,
  onSuccess,
  defaultDate,
  defaultAttendanceId,
}: EmployeeCorrectionRequestModalProps) {
  const { profile } = useAuth();
  const { toast } = useToast();

  const [date, setDate] = useState<string>(
    defaultDate || format(new Date(), 'yyyy-MM-dd')
  );
  const [correctionType, setCorrectionType] = useState<'arrival' | 'departure' | 'both' | 'reset_checkout'>('both');
  const [arrivalTime, setArrivalTime] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [departureNextDay, setDepartureNextDay] = useState(false);
  const [reason, setReason] = useState('');

  const [existingAttendance, setExistingAttendance] = useState<{
    id: string;
    check_in: string | null;
    check_out: string | null;
  } | null>(null);
  const [loadingExisting, setLoadingExisting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setReason('');
      setArrivalTime('');
      setDepartureTime('');
      setDepartureNextDay(false);
      setCorrectionType('both');
      return;
    }

    if (defaultDate) {
      setDate(defaultDate);
    }
  }, [isOpen, defaultDate]);

  // Load existing attendance for employee and date
  useEffect(() => {
    if (!isOpen || !profile?.id || !date) return;

    const checkExisting = async () => {
      try {
        setLoadingExisting(true);
        const { data, error } = await supabase
          .from('attendances')
          .select('id, check_in, check_out')
          .eq('employee_id', profile.id)
          .eq('attendance_date', date)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (error) throw error;

        if (data) {
          setExistingAttendance(data);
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
  }, [isOpen, profile?.id, date]);

  // Format ISO timestamps
  const computedCheckIn = useMemo(() => {
    if (correctionType === 'departure') return null;
    if (!arrivalTime) return null;
    return new Date(`${date}T${arrivalTime}:00`).toISOString();
  }, [correctionType, arrivalTime, date]);

  const computedCheckOut = useMemo(() => {
    if (correctionType === 'arrival') return null;
    if (!departureTime) return null;
    const base = new Date(`${date}T${departureTime}:00`);
    if (departureNextDay) {
      base.setDate(base.getDate() + 1);
    }
    return base.toISOString();
  }, [correctionType, departureTime, date, departureNextDay]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!profile?.id) {
      toast({
        title: 'Erreur',
        description: 'Vous devez être connecté.',
        variant: 'destructive',
      });
      return;
    }

    if (!date) {
      toast({
        title: 'Date requise',
        description: 'Veuillez sélectionner la date concernée.',
        variant: 'destructive',
      });
      return;
    }

    if (correctionType === 'reset_checkout') {
      if (!existingAttendance?.check_in) {
        toast({
          title: 'Pointage requis',
          description: 'Impossible de réinitialiser le départ s’il n’y a aucun pointage d’arrivée pour cette journée.',
          variant: 'destructive',
        });
        return;
      }
    } else {
      if (correctionType !== 'departure' && !arrivalTime) {
        toast({
          title: 'Heure d’arrivée requise',
          description: 'Veuillez saisir l’heure d’arrivée souhaitée.',
          variant: 'destructive',
        });
        return;
      }

      if (correctionType !== 'arrival' && !departureTime) {
        toast({
          title: 'Heure de départ requise',
          description: 'Veuillez saisir l’heure de départ souhaitée.',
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
          title: 'Heures incohérentes',
          description: 'L’heure de départ doit être postérieure à l’arrivée (activez J+1 si horaire de nuit).',
          variant: 'destructive',
        });
        return;
      }
    }

    if (!reason || reason.trim().length < 5) {
      toast({
        title: 'Motif obligatoire',
        description: 'Veuillez expliquer en détail la raison de votre demande (au moins 5 caractères).',
        variant: 'destructive',
      });
      return;
    }

    try {
      setSubmitting(true);

      const { data, error } = await supabase.rpc(
        'submit_attendance_correction_request',
        {
          p_attendance_date: date,
          p_correction_type: correctionType,
          p_requested_check_in: correctionType === 'reset_checkout' ? null : computedCheckIn,
          p_requested_check_out: correctionType === 'reset_checkout' ? null : computedCheckOut,
          p_reason: reason.trim(),
        }
      );

      if (error) throw error;

      toast({
        title: 'Demande transmise avec succès',
        description: 'Votre responsable a été notifié et examinera votre demande.',
      });

      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Erreur soumission demande:', err);
      toast({
        title: 'Erreur lors de la soumission',
        description: err?.message || 'Impossible d’enregistrer la demande.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-bold">
            <Clock className="h-5 w-5 text-primary" />
            Demande de régularisation de pointage
          </DialogTitle>
          <DialogDescription>
            Soumettez une demande de correction de vos heures à votre responsable en cas d'oubli, de problème technique ou d'anomalie.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {/* Date */}
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 font-medium text-xs">
              <Calendar className="h-4 w-4 text-primary" />
              Date du pointage à régulariser *
            </Label>
            <Input
              type="date"
              value={date}
              max={format(new Date(), 'yyyy-MM-dd')}
              onChange={(e) => setDate(e.target.value)}
              required
            />
          </div>

          {/* Pointage existant */}
          {loadingExisting ? (
            <div className="p-3 rounded-lg bg-muted/40 flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Vérification de vos pointages...
            </div>
          ) : existingAttendance ? (
            <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/70 text-blue-900 text-xs space-y-1">
              <div className="font-semibold text-blue-950 flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-blue-700" />
                Vos pointages actuellement enregistrés :
              </div>
              <div className="grid grid-cols-2 gap-2 text-slate-700 pt-0.5">
                <div>
                  Arrivée :{' '}
                  <span className="font-mono font-medium">
                    {existingAttendance.check_in
                      ? format(parseISO(existingAttendance.check_in), 'HH:mm')
                      : 'Non pointée'}
                  </span>
                </div>
                <div>
                  Départ :{' '}
                  <span className="font-mono font-medium">
                    {existingAttendance.check_out
                      ? format(parseISO(existingAttendance.check_out), 'HH:mm')
                      : 'Non pointé'}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
              <div>
                <span className="font-semibold">Aucun pointage existant pour ce jour.</span>
                <p className="mt-0.5 text-amber-800">
                  Votre demande permettra à votre responsable de créer votre présence pour cette journée.
                </p>
              </div>
            </div>
          )}

          {/* Type de correction */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium">Type de régularisation *</Label>
            <Select
              value={correctionType}
              onValueChange={(val: any) => setCorrectionType(val)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="both">Arrivée et Sortie</SelectItem>
                <SelectItem value="arrival">Arrivée uniquement</SelectItem>
                <SelectItem value="departure">Sortie uniquement</SelectItem>
                <SelectItem value="reset_checkout">Annuler / Réinitialiser mon départ (repointer)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Heures demandées ou Message d'annulation départ */}
          {correctionType === 'reset_checkout' ? (
            <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-950 text-xs space-y-1.5">
              <div className="font-semibold flex items-center gap-1.5 text-amber-900">
                <RotateCcw className="h-4 w-4 text-amber-600" />
                Demande d'annulation du pointage de départ
              </div>
              <p className="text-amber-800 leading-relaxed">
                Vous avez pointé votre départ par erreur ? Cette demande permettra à votre responsable d'effacer votre heure de départ (remise à null). Vous pourrez alors <strong>marquer à nouveau votre départ sur l'application</strong> à la fin effective de votre journée.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border">
              {correctionType !== 'departure' && (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Heure d'arrivée souhaitée *</Label>
                  <Input
                    type="time"
                    value={arrivalTime}
                    onChange={(e) => setArrivalTime(e.target.value)}
                    className="font-mono"
                    required={correctionType !== 'departure'}
                  />
                </div>
              )}

              {correctionType !== 'arrival' && (
                <div className="space-y-1">
                  <Label className="text-xs font-medium">Heure de sortie souhaitée *</Label>
                  <Input
                    type="time"
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value)}
                    className="font-mono"
                    required={correctionType !== 'arrival'}
                  />
                  <label className="flex items-center gap-1.5 text-xs text-indigo-700 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={departureNextDay}
                      onChange={(e) => setDepartureNextDay(e.target.checked)}
                      className="rounded"
                    />
                    Sortie J+1 (nuit)
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Motif obligatoire */}
          <div className="space-y-1.5">
            <Label className="text-xs font-medium flex items-center justify-between">
              <span>Motif détaillé de la demande *</span>
              <span className="text-[10px] text-muted-foreground">(Min. 5 caractères)</span>
            </Label>
            <Textarea
              placeholder="Expliquez la raison de l'oubli ou de l'anomalie de pointage..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              required
              className="resize-none"
            />
          </div>

          <DialogFooter className="pt-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Annuler
            </Button>
            <Button
              type="submit"
              disabled={submitting || reason.trim().length < 5}
              className="gap-1.5"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Envoyer la demande
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

