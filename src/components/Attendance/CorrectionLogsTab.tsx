import { useState, useEffect, useCallback, useMemo } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import {
  History,
  Loader2,
  RefreshCw,
  Search,
  User,
  Clock,
  CheckCircle2,
  XCircle,
  Sliders,
  X,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';

interface CorrectionLogItem {
  id: string;
  attendance_id: string | null;
  request_id: string | null;
  employee_id: string;
  action_by: string;
  action_type:
    | 'direct_regularization'
    | 'request_approved'
    | 'request_adjusted'
    | 'request_rejected'
    | 'request_cancelled';
  previous_check_in: string | null;
  previous_check_out: string | null;
  new_check_in: string | null;
  new_check_out: string | null;
  reason: string;
  metadata: any;
  created_at: string;
  employee?: {
    id: string;
    first_name: string;
    last_name: string;
  } | null;
  actor?: {
    id: string;
    first_name: string;
    last_name: string;
  } | null;
}

interface CorrectionLogsTabProps {
  structureId?: string;
}

export function CorrectionLogsTab({ structureId }: CorrectionLogsTabProps) {
  const [logs, setLogs] = useState<CorrectionLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [actionFilter, setActionFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadLogs = useCallback(
    async (silent = false) => {
      try {
        if (silent) setRefreshing(true);
        else setLoading(true);

        const { data, error } = await supabase
          .from('attendance_correction_logs')
          .select(`
            *,
            employee:employees!attendance_correction_logs_employee_id_fkey (
              id,
              first_name,
              last_name
            ),
            actor:employees!attendance_correction_logs_action_by_fkey (
              id,
              first_name,
              last_name
            )
          `)
          .order('created_at', { ascending: false })
          .limit(100);

        if (error) throw error;

        setLogs((data as unknown as CorrectionLogItem[]) || []);
      } catch (err) {
        console.error('Erreur chargement journal régularisations:', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      if (actionFilter !== 'all' && log.action_type !== actionFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const empName = `${log.employee?.first_name || ''} ${log.employee?.last_name || ''}`.toLowerCase();
        const actorName = `${log.actor?.first_name || ''} ${log.actor?.last_name || ''}`.toLowerCase();
        const reasonText = (log.reason || '').toLowerCase();
        if (!empName.includes(q) && !actorName.includes(q) && !reasonText.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [logs, actionFilter, searchQuery]);

  const renderActionBadge = (action: CorrectionLogItem['action_type']) => {
    switch (action) {
      case 'direct_regularization':
        return (
          <Badge className="bg-blue-100 text-blue-800 border-blue-200 hover:bg-blue-100 gap-1">
            <Clock className="h-3 w-3" /> Régularisation directe
          </Badge>
        );
      case 'request_approved':
        return (
          <Badge className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100 gap-1">
            <CheckCircle2 className="h-3 w-3" /> Demande approuvée
          </Badge>
        );
      case 'request_adjusted':
        return (
          <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200 hover:bg-indigo-100 gap-1">
            <Sliders className="h-3 w-3" /> Demande ajustée
          </Badge>
        );
      case 'request_rejected':
        return (
          <Badge className="bg-red-100 text-red-800 border-red-200 hover:bg-red-100 gap-1">
            <XCircle className="h-3 w-3" /> Demande refusée
          </Badge>
        );
      case 'request_cancelled':
        return (
          <Badge className="bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-100 gap-1">
            <X className="h-3 w-3" /> Demande annulée
          </Badge>
        );
      default:
        return <Badge variant="outline">{action}</Badge>;
    }
  };

  return (
    <div className="space-y-4">
      {/* Filters bar */}
      <Card>
        <CardContent className="pt-5 pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">
                Type d'opération
              </label>
              <Select value={actionFilter} onValueChange={setActionFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Toutes les opérations" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Toutes les opérations</SelectItem>
                  <SelectItem value="direct_regularization">Régularisation directe</SelectItem>
                  <SelectItem value="request_approved">Demande approuvée</SelectItem>
                  <SelectItem value="request_adjusted">Demande ajustée</SelectItem>
                  <SelectItem value="request_rejected">Demande refusée</SelectItem>
                  <SelectItem value="request_cancelled">Demande annulée</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">
                Rechercher un employé ou auteur
              </label>
              <div className="relative">
                <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                <Input
                  placeholder="Ex : Paul, Martin..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Logs Table / List */}
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p>Chargement du journal d'audit...</p>
        </div>
      ) : filteredLogs.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <History className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
            <p className="font-medium text-slate-800">Aucun historique d'audit disponible</p>
            <p className="text-xs text-muted-foreground mt-1">
              Les actions de régularisation seront répertoriées ici de manière immuable.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-muted-foreground text-xs font-semibold">
                  <th className="px-4 py-3 text-left">Date & Heure</th>
                  <th className="px-4 py-3 text-left">Employé</th>
                  <th className="px-4 py-3 text-left">Opération</th>
                  <th className="px-4 py-3 text-left">Effectué par</th>
                  <th className="px-4 py-3 text-left">Anciennes heures</th>
                  <th className="px-4 py-3 text-left">Nouvelles heures</th>
                  <th className="px-4 py-3 text-left">Motif / Justification</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredLogs.map((log) => {
                  const empName = log.employee
                    ? `${log.employee.first_name} ${log.employee.last_name}`
                    : 'Employé';
                  const actorName = log.actor
                    ? `${log.actor.first_name} ${log.actor.last_name}`
                    : 'Système';

                  return (
                    <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="px-4 py-3 text-xs whitespace-nowrap font-mono text-slate-600">
                        {format(parseISO(log.created_at), 'dd/MM/yyyy HH:mm:ss')}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {empName}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {renderActionBadge(log.action_type)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {actorName}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {log.previous_check_in
                          ? format(parseISO(log.previous_check_in), 'HH:mm')
                          : '—'}{' '}
                        →{' '}
                        {log.previous_check_out
                          ? format(parseISO(log.previous_check_out), 'HH:mm')
                          : '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {log.new_check_in ? format(parseISO(log.new_check_in), 'HH:mm') : '—'}{' '}
                        →{' '}
                        {log.new_check_out ? format(parseISO(log.new_check_out), 'HH:mm') : '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 italic max-w-xs truncate">
                        "{log.reason}"
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

