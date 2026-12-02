import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ui/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Clock,
  CheckCircle2,
  XCircle,
  X,
  Loader2,
  RefreshCw,
  AlertCircle,
  FileQuestion,
  Calendar,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';

interface EmployeeRequestItem {
  id: string;
  attendance_id: string | null;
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
  created_at: string;
}

interface EmployeeCorrectionRequestsListProps {
  onRefreshNeeded?: () => void;
}

export function EmployeeCorrectionRequestsList({
  onRefreshNeeded,
}: EmployeeCorrectionRequestsListProps) {
  const { profile } = useAuth();
  const { toast } = useToast();

  const [requests, setRequests] = useState<EmployeeRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const loadMyRequests = useCallback(async () => {
    if (!profile?.id) return;

    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('attendance_correction_requests')
        .select('*')
        .eq('employee_id', profile.id)
        .order('created_at', { ascending: false });

      if (error) throw error;

      setRequests((data as unknown as EmployeeRequestItem[]) || []);
    } catch (err: any) {
      console.error('Erreur chargement de mes demandes:', err);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    loadMyRequests();
  }, [loadMyRequests]);

  const handleCancel = async (id: string) => {
    try {
      setCancellingId(id);

      const { error } = await supabase.rpc('cancel_attendance_correction_request', {
        p_request_id: id,
      });

      if (error) throw error;

      toast({
        title: 'Demande annulée',
        description: 'Votre demande de régularisation a été annulée.',
      });

      await loadMyRequests();
      if (onRefreshNeeded) onRefreshNeeded();
    } catch (err: any) {
      console.error('Erreur annulation demande:', err);
      toast({
        title: 'Erreur',
        description: err?.message || 'Impossible d’annuler la demande.',
        variant: 'destructive',
      });
    } finally {
      setCancellingId(null);
    }
  };

  const renderBadge = (status: EmployeeRequestItem['status']) => {
    switch (status) {
      case 'pending':
        return (
          <Badge variant="outline" className="bg-amber-50 text-amber-800 border-amber-300 gap-1 text-xs">
            <Clock className="h-3 w-3" /> En attente du responsable
          </Badge>
        );
      case 'approved':
        return (
          <Badge variant="outline" className="bg-green-50 text-green-800 border-green-300 gap-1 text-xs">
            <CheckCircle2 className="h-3 w-3" /> Approuvée
          </Badge>
        );
      case 'rejected':
        return (
          <Badge variant="outline" className="bg-red-50 text-red-800 border-red-300 gap-1 text-xs">
            <XCircle className="h-3 w-3" /> Refusée
          </Badge>
        );
      case 'cancelled':
        return (
          <Badge variant="outline" className="bg-slate-100 text-slate-700 border-slate-300 gap-1 text-xs">
            <X className="h-3 w-3" /> Annulée
          </Badge>
        );
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  if (loading) {
    return (
      <div className="py-8 flex items-center justify-center gap-2 text-muted-foreground text-sm">
        <Loader2 className="h-5 w-5 animate-spin text-primary" />
        Chargement de vos demandes...
      </div>
    );
  }

  if (requests.length === 0) {
    return (
      <div className="py-6 text-center text-muted-foreground bg-slate-50/60 rounded-lg border border-dashed">
        <FileQuestion className="h-8 w-8 mx-auto text-muted-foreground/40 mb-2" />
        <p className="text-sm font-medium text-slate-700">Aucune demande de régularisation</p>
        <p className="text-xs text-muted-foreground mt-0.5">
          Vous n'avez soumis aucune demande de correction de pointage pour le moment.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {requests.map((item) => {
        const isCancelling = cancellingId === item.id;

        return (
          <Card key={item.id} className="border shadow-none hover:border-slate-300 transition-colors">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  <span className="font-semibold text-sm text-slate-900">
                    Présence du {format(parseISO(item.attendance_date), 'dd/MM/yyyy')}
                  </span>
                  {renderBadge(item.status)}
                </div>

                <span className="text-xs text-muted-foreground">
                  Envoyé le {format(parseISO(item.created_at), 'dd/MM/yyyy HH:mm')}
                </span>
              </div>

              {/* Heures demandées vs heures retenues */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-3 rounded border">
                <div>
                  <div className="text-muted-foreground font-medium mb-1">
                    Heures initiales constatées :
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
                    {item.status === 'approved' ? 'Heures validées :' : 'Heures souhaitées :'}
                  </div>
                  <div className="font-mono font-bold text-indigo-950">
                    Arrivée :{' '}
                    {item.approved_check_in
                      ? format(parseISO(item.approved_check_in), 'HH:mm')
                      : item.requested_check_in
                      ? format(parseISO(item.requested_check_in), 'HH:mm')
                      : 'Inchangée'}
                  </div>
                  <div className="font-mono font-bold text-indigo-950">
                    Départ :{' '}
                    {item.correction_type === 'reset_checkout' ? (
                      <span className="text-amber-700 font-semibold">
                        {item.status === 'approved'
                          ? 'Remis à NULL (vous pouvez repointer votre départ)'
                          : 'Annulation demandée (remise à NULL pour repointer)'}
                      </span>
                    ) : item.approved_check_out ? (
                      format(parseISO(item.approved_check_out), 'HH:mm')
                    ) : item.requested_check_out ? (
                      format(parseISO(item.requested_check_out), 'HH:mm')
                    ) : (
                      'Inchangée'
                    )}
                  </div>
                </div>
              </div>

              {/* Motif */}
              <div className="text-xs">
                <span className="font-medium text-slate-700">Votre motif : </span>
                <span className="text-slate-800 italic">"{item.reason}"</span>
              </div>

              {/* Réponse du manager */}
              {item.rejection_reason && (
                <div className="text-xs p-2.5 rounded bg-red-50 text-red-900 border border-red-200">
                  <span className="font-semibold">Motif du refus du responsable : </span>
                  {item.rejection_reason}
                </div>
              )}

              {item.manager_note && (
                <div className="text-xs p-2.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                  <span className="font-semibold">Explication du responsable (ajustement) : </span>
                  {item.manager_note}
                </div>
              )}

              {/* Action annuler */}
              {item.status === 'pending' && (
                <div className="pt-1 flex justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleCancel(item.id)}
                    disabled={isCancelling}
                    className="text-red-600 hover:text-red-700 hover:bg-red-50 h-8 text-xs"
                  >
                    {isCancelling ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                    ) : (
                      <X className="h-3.5 w-3.5 mr-1" />
                    )}
                    Annuler cette demande
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

