import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ui/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  Sliders,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';

export interface CorrectionRequestItem {
  id: string;
  attendance_id: string | null;
  employee_id: string;
  structure_id: string;
  site_id: string | null;
  attendance_date: string;
  correction_type: 'arrival' | 'departure' | 'both' | 'reset_checkout';
  original_check_in: string | null;
  original_check_out: string | null;
  requested_check_in: string | null;
  requested_check_out: string | null;
  approved_check_in: string | null;
  approved_check_out: string | null;
  reason: string;
  rejection_reason: string | null;
  manager_note: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  employee?: {
    id: string;
    first_name: string;
    last_name: string;
    positions?: { name: string } | null;
  } | null;
  site?: {
    id: string;
    name: string;
  } | null;
}

interface CorrectionRequestsManagerTabProps {
  structureId?: string;
  onRequestCountChange?: (count: number) => void;
}

export function CorrectionRequestsManagerTab({
  structureId,
  onRequestCountChange,
}: CorrectionRequestsManagerTabProps) {
  const { profile } = useAuth();
  const { toast } = useToast();

  const [requests, setRequests] = useState<CorrectionRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  // Modals state
  const [rejectingItem, setRejectingItem] = useState<CorrectionRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [adjustingItem, setAdjustingItem] = useState<CorrectionRequestItem | null>(null);
  const [adjustedArrival, setAdjustedArrival] = useState('');
  const [adjustedDeparture, setAdjustedDeparture] = useState('');
  const [adjustedDepartureNextDay, setAdjustedDepartureNextDay] = useState(false);
  const [adjustReason, setAdjustReason] = useState('');

  const [actionProcessingId, setActionProcessingId] = useState<string | null>(null);

  // Load requests
  const loadRequests = useCallback(
    async (silent = false) => {
      if (!structureId) return;

      try {
        if (silent) setRefreshing(true);
        else setLoading(true);

        const { data, error } = await supabase
          .from('attendance_correction_requests')
          .select(`
            *,
            employee:employees (
              id,
              first_name,
              last_name,
              positions (name)
            ),
            site:sites (
              id,
              name
            )
          `)
          .eq('structure_id', structureId)
          .order('created_at', { ascending: false });

        if (error) throw error;

        const list = (data as unknown as CorrectionRequestItem[]) || [];
        setRequests(list);

        const pendingCount = list.filter((r) => r.status === 'pending').length;
        if (onRequestCountChange) {
          onRequestCountChange(pendingCount);
        }
      } catch (err: any) {
        console.error('Erreur chargement demandes régularisation:', err);
        toast({
          title: 'Erreur',
          description: 'Impossible de charger les demandes de régularisation.',
          variant: 'destructive',
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [structureId, onRequestCountChange, toast]
  );

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  // Approve action
  const handleApprove = async (item: CorrectionRequestItem) => {
    try {
      setActionProcessingId(item.id);

      const { error } = await supabase.rpc('review_attendance_correction_request', {
        p_request_id: item.id,
        p_decision: 'approve',
        p_reason: 'Demande approuvée par le responsable',
      });

      if (error) throw error;

      toast({
        title: 'Demande approuvée',
        description: `Le pointage de ${item.employee?.first_name || 'l\'employé'} a été régularisé avec succès.`,
      });

      await loadRequests(true);
    } catch (err: any) {
      console.error('Erreur approbation:', err);
      toast({
        title: 'Erreur lors de l’approbation',
        description: err?.message || 'Une erreur est survenue.',
        variant: 'destructive',
      });
    } finally {
      setActionProcessingId(null);
    }
  };

  // Reject action
  const handleConfirmReject = async () => {
    if (!rejectingItem) return;
    if (!rejectReason || rejectReason.trim().length < 3) {
      toast({
        title: 'Motif obligatoire',
        description: 'Veuillez saisir un motif de refus d’au moins 3 caractères.',
        variant: 'destructive',
      });
      return;
    }

    try {
      setActionProcessingId(rejectingItem.id);

      const { error } = await supabase.rpc('review_attendance_correction_request', {
        p_request_id: rejectingItem.id,
        p_decision: 'reject',
        p_reason: rejectReason.trim(),
      });

      if (error) throw error;

      toast({
        title: 'Demande refusée',
        description: 'Le refus et le motif ont été consignés.',
      });

      setRejectingItem(null);
      setRejectReason('');
      await loadRequests(true);
    } catch (err: any) {
      console.error('Erreur refus:', err);
      toast({
        title: 'Erreur lors du refus',
        description: err?.message || 'Une erreur est survenue.',
        variant: 'destructive',
      });
    } finally {
      setActionProcessingId(null);
    }
  };

  // Open adjust modal
  const openAdjustModal = (item: CorrectionRequestItem) => {
    setAdjustingItem(item);
    setAdjustReason('');
    setAdjustedDepartureNextDay(false);

    if (item.requested_check_in) {
      setAdjustedArrival(format(parseISO(item.requested_check_in), 'HH:mm'));
    } else if (item.original_check_in) {
      setAdjustedArrival(format(parseISO(item.original_check_in), 'HH:mm'));
    } else {
      setAdjustedArrival('');
    }

    if (item.requested_check_out) {
      setAdjustedDeparture(format(parseISO(item.requested_check_out), 'HH:mm'));
    } else if (item.original_check_out) {
      setAdjustedDeparture(format(parseISO(item.original_check_out), 'HH:mm'));
    } else {
      setAdjustedDeparture('');
    }
  };

  // Confirm adjust action
  const handleConfirmAdjust = async () => {
    if (!adjustingItem) return;

    if (!adjustReason || adjustReason.trim().length < 3) {
      toast({
        title: 'Justification obligatoire',
        description: 'Veuillez expliquer la raison de l’ajustement des heures demandées.',
        variant: 'destructive',
      });
      return;
    }

    let finalIn: string | null = null;
    let finalOut: string | null = null;

    if (adjustedArrival) {
      finalIn = new Date(`${adjustingItem.attendance_date}T${adjustedArrival}:00`).toISOString();
    }
    if (adjustedDeparture) {
      const outDate = new Date(`${adjustingItem.attendance_date}T${adjustedDeparture}:00`);
      if (adjustedDepartureNextDay) {
        outDate.setDate(outDate.getDate() + 1);
      }
      finalOut = outDate.toISOString();
    }

    if (finalIn && finalOut && new Date(finalOut) < new Date(finalIn)) {
      toast({
        title: 'Heures invalides',
        description: 'L’heure de sortie doit être postérieure à l’heure d’arrivée.',
        variant: 'destructive',
      });
      return;
    }

    try {
      setActionProcessingId(adjustingItem.id);

      const { error } = await supabase.rpc('review_attendance_correction_request', {
        p_request_id: adjustingItem.id,
        p_decision: 'adjust',
        p_reason: adjustReason.trim(),
        p_adjusted_check_in: finalIn,
        p_adjusted_check_out: finalOut,
      });

      if (error) throw error;

      toast({
        title: 'Demande ajustée et validée',
        description: 'Les nouvelles heures retenues ont été appliquées avec succès.',
      });

      setAdjustingItem(null);
      await loadRequests(true);
    } catch (err: any) {
      console.error('Erreur ajustement:', err);
      toast({
        title: 'Erreur lors de l’ajustement',
        description: err?.message || 'Une erreur est survenue.',
        variant: 'destructive',
      });
    } finally {
      setActionProcessingId(null);
    }
  };

  // Filtered list
  const filteredRequests = useMemo(() => {
    return requests.filter((item) => {
      // Status
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      // Date
      if (dateFilter && item.attendance_date !== dateFilter) {
        return false;
      }
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const empName = `${item.employee?.first_name || ''} ${item.employee?.last_name || ''}`.toLowerCase();
        const reasonText = (item.reason || '').toLowerCase();
        if (!empName.includes(q) && !reasonText.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [requests, statusFilter, dateFilter, searchQuery]);

  const renderStatusBadge = (status: CorrectionRequestItem['status']) => {
    switch (status) {
      case 'pending':
        return (
          <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 gap-1">
            <Clock className="h-3 w-3" /> En attente
          </Badge>
        );
      case 'approved':
        return (
          <Badge variant="outline" className="bg-green-50 text-green-800 border-green-300 gap-1">
            <CheckCircle2 className="h-3 w-3" /> Approuvée
          </Badge>
        );
      case 'rejected':
        return (
          <Badge variant="outline" className="bg-red-50 text-red-800 border-red-300 gap-1">
            <XCircle className="h-3 w-3" /> Refusée
          </Badge>
        );
      case 'cancelled':
        return (
          <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 gap-1">
            <X className="h-3 w-3" /> Annulée
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getCorrectionTypeLabel = (type: CorrectionRequestItem['correction_type']) => {
    switch (type) {
      case 'arrival':
        return 'Arrivée uniquement';
      case 'departure':
        return 'Sortie uniquement';
      case 'both':
        return 'Arrivée et Sortie';
      case 'reset_checkout':
        return 'Réinitialisation départ (repointer)';
      default:
        return type;
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters bar */}
      <Card>
        <CardContent className="pt-5 pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Status select */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Filter className="h-3 w-3" /> Statut
              </label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Filtrer par statut" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les statuts</SelectItem>
                  <SelectItem value="pending">En attente uniquement</SelectItem>
                  <SelectItem value="approved">Approuvées</SelectItem>
                  <SelectItem value="rejected">Refusées</SelectItem>
                  <SelectItem value="cancelled">Annulées</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Date filter */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">
                Date de la présence
              </label>
              <div className="flex items-center gap-1">
                <Input
                  type="date"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="w-full"
                />
                {dateFilter && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setDateFilter('')}
                    className="h-9 px-2 text-muted-foreground"
                    title="Effacer la date"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>

            {/* Employee search */}
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-semibold text-muted-foreground">
                Rechercher un employé ou motif
              </label>
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                <Input
                  placeholder="Ex : Martin, oubli badge..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Requests List */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p>Chargement des demandes de régularisation...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <Clock className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="font-medium text-slate-800">Aucune demande trouvée</p>
            <p className="text-xs text-muted-foreground mt-1">
              {statusFilter === 'pending'
                ? 'Toutes les demandes de régularisation ont été traitées.'
                : 'Aucune demande ne correspond à vos critères de filtrage.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map((item) => {
            const isProcessing = actionProcessingId === item.id;
            const empName = item.employee
              ? `${item.employee.first_name} ${item.employee.last_name}`
              : 'Employé inconnu';

            return (
              <Card
                key={item.id}
                className="overflow-hidden border transition-all hover:shadow-sm"
              >
                <CardContent className="p-4 sm:p-5">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    {/* Infos demandeur & date */}
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-base">
                          {empName}
                        </span>
                        {item.employee?.positions?.name && (
                          <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {item.employee.positions.name}
                          </span>
                        )}
                        {renderStatusBadge(item.status)}
                        <span className="text-xs text-muted-foreground ml-auto lg:ml-0">
                          Soumis le {format(parseISO(item.created_at), 'dd/MM/yyyy HH:mm')}
                        </span>
                      </div>

                      <div className="text-sm font-medium text-indigo-900 flex items-center gap-1.5">
                        <Clock className="h-4 w-4 text-indigo-600" />
                        Présence du {format(parseISO(item.attendance_date), 'dd/MM/yyyy')}
                        <span className="text-xs font-normal text-slate-500">
                          ({getCorrectionTypeLabel(item.correction_type)})
                        </span>
                        {item.site?.name && (
                          <span className="text-xs text-slate-500">
                            • Site : {item.site.name}
                          </span>
                        )}
                      </div>

                      {/* Comparatif heures */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs bg-slate-50/80 p-3 rounded-lg border">
                        <div>
                          <div className="text-muted-foreground font-medium mb-1">
                            Heures initialement constatées :
                          </div>
                          <div className="font-mono text-slate-700">
                            Arrivée :{' '}
                            {item.original_check_in
                              ? format(parseISO(item.original_check_in), 'HH:mm')
                              : 'Non pointée'}
                          </div>
                          <div className="font-mono text-slate-700">
                            Départ :{' '}
                            {item.original_check_out
                              ? format(parseISO(item.original_check_out), 'HH:mm')
                              : 'Non pointé'}
                          </div>
                        </div>

                        <div>
                          <div className="text-indigo-800 font-semibold mb-1">
                            Heures demandées par l'employé :
                          </div>
                          <div className="font-mono font-bold text-indigo-950">
                            Arrivée :{' '}
                            {item.requested_check_in
                              ? format(parseISO(item.requested_check_in), 'HH:mm')
                              : 'Inchangée'}
                          </div>
                          <div className="font-mono font-bold text-indigo-950">
                            Départ :{' '}
                            {item.correction_type === 'reset_checkout' ? (
                              <span className="text-amber-700 font-semibold">Remise à NULL demandée (repointer permis)</span>
                            ) : item.requested_check_out ? (
                              format(parseISO(item.requested_check_out), 'HH:mm')
                            ) : (
                              'Inchangée'
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Motif employé */}
                      <div className="text-xs pt-1">
                        <span className="font-semibold text-slate-700">Motif : </span>
                        <span className="text-slate-800 italic">"{item.reason}"</span>
                      </div>

                      {/* Notes / explications si décision déjà prise */}
                      {item.rejection_reason && (
                        <div className="text-xs p-2 rounded bg-red-50 text-red-800 border border-red-200">
                          <span className="font-semibold">Motif du refus : </span>
                          {item.rejection_reason}
                        </div>
                      )}

                      {item.manager_note && (
                        <div className="text-xs p-2 rounded bg-amber-50 text-amber-900 border border-amber-200">
                          <span className="font-semibold">Note / Ajustement du responsable : </span>
                          {item.manager_note}
                        </div>
                      )}
                    </div>

                    {/* Actions pour statut pending */}
                    {item.status === 'pending' && (
                      <div className="flex flex-row lg:flex-col items-center justify-end gap-2 pt-2 lg:pt-0 border-t lg:border-t-0">
                        <Button
                          size="sm"
                          variant="default"
                          className="bg-green-700 hover:bg-green-800 text-white gap-1 w-full sm:w-auto"
                          onClick={() => handleApprove(item)}
                          disabled={isProcessing}
                        >
                          {isProcessing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          Approuver
                        </Button>

                        <Button
                          size="sm"
                          variant="outline"
                          className="text-indigo-700 border-indigo-200 hover:bg-indigo-50 gap-1 w-full sm:w-auto"
                          onClick={() => openAdjustModal(item)}
                          disabled={isProcessing}
                        >
                          <Sliders className="h-3.5 w-3.5" />
                          Ajuster
                        </Button>

                        <Button
                          size="sm"
                          variant="outline"
                          className="text-red-700 border-red-200 hover:bg-red-50 gap-1 w-full sm:w-auto"
                          onClick={() => {
                            setRejectingItem(item);
                            setRejectReason('');
                          }}
                          disabled={isProcessing}
                        >
                          <X className="h-3.5 w-3.5" />
                          Refuser
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Refus */}
      <Dialog open={!!rejectingItem} onOpenChange={(open) => !open && setRejectingItem(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <XCircle className="h-5 w-5" />
              Refuser la demande de régularisation
            </DialogTitle>
            <DialogDescription>
              Un motif de refus obligatoire doit être transmis à l'employé.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <Label className="text-xs font-semibold">Motif du refus *</Label>
            <Textarea
              placeholder="Ex : Horaires non conformes au planning, justificatif insuffisant..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={3}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejectingItem(null)}
              disabled={!!actionProcessingId}
            >
              Annuler
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmReject}
              disabled={!!actionProcessingId || rejectReason.trim().length < 3}
            >
              {actionProcessingId ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              ) : null}
              Confirmer le refus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Ajustement */}
      <Dialog open={!!adjustingItem} onOpenChange={(open) => !open && setAdjustingItem(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-indigo-700">
              <Sliders className="h-5 w-5" />
              Ajuster les heures et valider
            </DialogTitle>
            <DialogDescription>
              Modifiez les heures demandées par l'employé avant validation en fournissant une justification.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Arrivée retenue</Label>
                <Input
                  type="time"
                  value={adjustedArrival}
                  onChange={(e) => setAdjustedArrival(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs">Sortie retenue</Label>
                <Input
                  type="time"
                  value={adjustedDeparture}
                  onChange={(e) => setAdjustedDeparture(e.target.value)}
                  className="font-mono"
                />
                <label className="flex items-center gap-1.5 text-xs text-indigo-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={adjustedDepartureNextDay}
                    onChange={(e) => setAdjustedDepartureNextDay(e.target.checked)}
                    className="rounded"
                  />
                  Sortie J+1
                </label>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Justification de l'ajustement *</Label>
              <Textarea
                placeholder="Ex : Sortie ajustée à 17h00 selon le planning de garde validé..."
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                rows={3}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAdjustingItem(null)}
              disabled={!!actionProcessingId}
            >
              Annuler
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={handleConfirmAdjust}
              disabled={!!actionProcessingId || adjustReason.trim().length < 3}
              className="bg-indigo-700 hover:bg-indigo-800 text-white"
            >
              {actionProcessingId ? (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              ) : null}
              Appliquer l'ajustement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

