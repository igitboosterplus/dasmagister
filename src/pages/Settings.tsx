import { useEffect, useState } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import AccessSettings from '@/components/AccessSettings';
import { PositionPermissions } from '@/components/PositionPermissions';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Navigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';

import { useToast } from '@/hooks/use-toast';

import {
  Settings as SettingsIcon,
  Plus,
  Loader2,
  Building2,
  BriefcaseBusiness,
  RefreshCw,
} from 'lucide-react';

interface Structure {
  id: string;
  name: string;
  code: string;
}

import { missingPositions, positionFields, type Position } from '@/lib/positions';
import { useAuth } from '@/hooks/useAuth';

export default function Settings() {
  const {role,loading:authLoading}=useAuth()
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [isAddingStructure, setIsAddingStructure] = useState(false);
  const [isAddingPosition, setIsAddingPosition] = useState(false);

  const [structures, setStructures] = useState<Structure[]>([]);
  const [positions, setPositions] = useState<Position[]>([]);

  const [newStructure, setNewStructure] = useState({
    name: '',
    code: '',
  });

  const [newPosition, setNewPosition] = useState('');
  const [positionScope,setPositionScope]=useState('')
  const [responsible,setResponsible]=useState(false)
  const missing=missingPositions(structures,positions)
  async function addDefaults(){
    if(role!=='admin'||submitting||!missing.length)return
    setSubmitting(true)
    try {
      const {error}=await supabase.from('positions').insert(missing)
      if(error)throw error
      toast({title:'Postes ajoutés',description:missing.map(p=>p.name).join(', ')})
      await fetchSettings()
    }catch{
      toast({title:'Ajout impossible',description:'Vérifiez vos droits et actualisez la liste des postes.',variant:'destructive'})
    }finally{setSubmitting(false)}
  }

  /**
   * Chargement des paramètres globaux
   */
  const fetchSettings = async () => {
    setLoading(true);

    try {
      const [structuresResult, positionsResult] = await Promise.all([
        supabase
          .from('structures')
          .select('id, name, code')
          .order('name', { ascending: true }),

        supabase
          .from('positions')
          .select(positionFields)
          .order('name', { ascending: true }),
      ]);

      if (structuresResult.error) {
        throw structuresResult.error;
      }

      if (positionsResult.error) {
        throw positionsResult.error;
      }

      setStructures(structuresResult.data ?? []);
      setPositions(positionsResult.data ?? []);
    } catch (error) {
      console.error('Erreur chargement paramètres:', error);

      toast({
        title: 'Erreur',
        description:
          'Impossible de charger les paramètres du système.',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (role==='admin') fetchSettings();
  }, [role]);

  /**
   * Ajout d'une structure
   */
  const handleAddStructure = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    const name = newStructure.name.trim();
    const code = newStructure.code.trim().toUpperCase();

    if (!name || !code) {
      toast({
        title: 'Champs requis',
        description: 'Le nom et le code de la structure sont obligatoires.',
        variant: 'destructive',
      });

      return;
    }

    setSubmitting(true);

    try {
      /**
       * Vérification du code avant insertion
       */
      const { data: existingStructure, error: checkError } = await supabase
        .from('structures')
        .select('id')
        .eq('code', code)
        .maybeSingle();

      if (checkError) {
        throw checkError;
      }

      if (existingStructure) {
        toast({
          title: 'Structure déjà existante',
          description: `Le code "${code}" est déjà utilisé.`,
          variant: 'destructive',
        });

        return;
      }

      const { error } = await supabase
        .from('structures')
        .insert({
          name,
          code,
        });

      if (error) {
        throw error;
      }

      toast({
        title: 'Structure créée',
        description: `La structure "${name}" a été ajoutée avec succès.`,
      });

      setNewStructure({
        name: '',
        code: '',
      });

      setIsAddingStructure(false);

      await fetchSettings();
    } catch (error) {
      console.error('Erreur ajout structure:', error);

      toast({
        title: 'Erreur',
        description:
          error instanceof Error
            ? error.message
            : 'Impossible de créer la structure.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * Ajout d'un poste
   */
  const handleAddPosition = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    const name = newPosition.trim();

    if (!name) {
      toast({
        title: 'Champ requis',
        description: 'Le nom du poste est obligatoire.',
        variant: 'destructive',
      });

      return;
    }

    setSubmitting(true);

    try {
      /**
       * Vérification des doublons
       */
      const { data: existingPosition, error: checkError } = await supabase
        .from('positions')
        .select('id')
        .ilike('name', name)
        .maybeSingle();

      if (checkError) {
        throw checkError;
      }

      if (existingPosition) {
        toast({
          title: 'Poste déjà existant',
          description: `Le poste "${name}" existe déjà.`,
          variant: 'destructive',
        });

        return;
      }

      const { error } = await supabase
        .from('positions')
        .insert({
          name,
          structure_id:positionScope||null,
          is_responsible_position:responsible,
        });

      if (error) {
        throw error;
      }

      toast({
        title: 'Poste créé',
        description: `Le poste "${name}" a été ajouté avec succès.`,
      });

      setNewPosition('');
      setPositionScope('');
      setResponsible(false);
      setIsAddingPosition(false);

      await fetchSettings();
    } catch (error) {
      console.error('Erreur ajout poste:', error);

      toast({
        title: 'Erreur',
        description:
          error instanceof Error
            ? error.message
            : 'Impossible de créer le poste.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  /**
   * Etat de chargement
   */
  if (!authLoading && role!=='admin') return <Navigate to="/dashboard" replace/>
  if (loading || authLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="animate-fade-in max-w-5xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="page-title flex items-center gap-2">
              <SettingsIcon className="h-6 w-6" />
              Paramètres du système
            </h1>

            <p className="text-sm text-muted-foreground mt-1">
              Gérez les structures, les postes et les accès du personnel.
            </p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={fetchSettings}
            disabled={loading}
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Actualiser
          </Button>
        </div>

        <Tabs defaultValue="general">
          <TabsList className="grid w-full grid-cols-2 h-auto">
            <TabsTrigger className="whitespace-normal" value="general">Structures et postes</TabsTrigger>
            <TabsTrigger className="whitespace-normal" value="access">Gestion des accès</TabsTrigger>
          </TabsList>
          <TabsContent value="access" className="space-y-5">
            <PositionPermissions structures={structures} positions={positions} />
            <details><summary className="cursor-pointer mb-4 font-medium">Rôles individuels et responsabilités de site</summary><AccessSettings /></details>
          </TabsContent>
          <TabsContent value="general">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* ============================================================
              STRUCTURES
          ============================================================ */}
          <Card className="stat-card">
            <CardHeader className="flex flex-row items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-primary" />

                <div>
                  <CardTitle className="text-lg">
                    Structures
                  </CardTitle>

                  <p className="text-xs text-muted-foreground mt-1">
                    {structures.length}{' '}
                    {structures.length > 1
                      ? 'structures configurées'
                      : 'structure configurée'}
                  </p>
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setIsAddingStructure((previous) => !previous)
                }
              >
                <Plus className="h-4 w-4 mr-2" />
                Ajouter
              </Button>
            </CardHeader>

            <CardContent>
              {isAddingStructure && (
                <form
                  onSubmit={handleAddStructure}
                  className="mb-5 rounded-lg border bg-muted/30 p-4 space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="structure-name">
                      Nom de la structure
                    </Label>

                    <Input
                      id="structure-name"
                      placeholder="Ex. Direction Générale"
                      value={newStructure.name}
                      onChange={(event) =>
                        setNewStructure((previous) => ({
                          ...previous,
                          name: event.target.value,
                        }))
                      }
                      disabled={submitting}
                      required
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="structure-code">
                      Code de la structure
                    </Label>

                    <Input
                      id="structure-code"
                      placeholder="Ex. DG"
                      value={newStructure.code}
                      onChange={(event) =>
                        setNewStructure((previous) => ({
                          ...previous,
                          code: event.target.value,
                        }))
                      }
                      disabled={submitting}
                      required
                    />
                  </div>

                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="flex-1"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Enregistrement...
                        </>
                      ) : (
                        'Enregistrer'
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => {
                        setIsAddingStructure(false);
                        setNewStructure({
                          name: '',
                          code: '',
                        });
                      }}
                    >
                      Annuler
                    </Button>
                  </div>
                </form>
              )}

              {structures.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  Aucune structure configurée.
                </div>
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto pr-2">
                  {structures.map((structure) => (
                    <li
                      key={structure.id}
                      className="p-3 border rounded-md flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="font-medium truncate">
                        {structure.name}
                      </span>

                      <span className="shrink-0 text-xs px-2 py-1 bg-muted rounded">
                        {structure.code}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {/* ============================================================
              POSTES
          ============================================================ */}
          <Card className="stat-card">
            <CardHeader className="flex flex-row items-center justify-between">
              <div className="flex items-center gap-2">
                <BriefcaseBusiness className="h-5 w-5 text-primary" />

                <div>
                  <CardTitle className="text-lg">
                    Postes
                  </CardTitle>

                  <p className="text-xs text-muted-foreground mt-1">
                    {positions.length}{' '}
                    {positions.length > 1
                      ? 'postes configurés'
                      : 'poste configuré'}
                  </p>
                </div>
              </div>

              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setIsAddingPosition((previous) => !previous)
                }
              >
                <Plus className="h-4 w-4 mr-2" />
                Ajouter
              </Button>
            </CardHeader>

            <CardContent>
              {role==='admin' && missing.length>0 && (
                <div className="mb-4 rounded-lg border p-3 space-y-2">
                  <p className="text-sm">Postes manquants pour DAS et Magistère</p>
                  <p className="text-xs text-muted-foreground">{missing.map(p=>p.name).join(', ')}</p>
                  <Button disabled={submitting} onClick={addDefaults}>Ajouter les postes manquants</Button>
                </div>
              )}
              {isAddingPosition && (
                <form
                  onSubmit={handleAddPosition}
                  className="mb-5 rounded-lg border bg-muted/30 p-4 space-y-4"
                >
                  <div className="space-y-2">
                    <Label htmlFor="scope">Structure du poste</Label>
                    <select id="scope" className="w-full rounded border bg-background p-2" value={positionScope} onChange={e=>setPositionScope(e.target.value)}>
                      <option value="">Toutes les structures</option>
                      {structures.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <label className="flex gap-2 text-sm"><input type="checkbox" checked={responsible} onChange={e=>setResponsible(e.target.checked)}/>Responsabilité d’un site</label>
                    <Label htmlFor="position-name">
                      Nom du poste
                    </Label>

                    <Input
                      id="position-name"
                      placeholder="Ex. Responsable RH"
                      value={newPosition}
                      onChange={(event) =>
                        setNewPosition(event.target.value)
                      }
                      disabled={submitting}
                      required
                    />
                  </div>

                  <div className="flex gap-2">
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="flex-1"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Enregistrement...
                        </>
                      ) : (
                        'Enregistrer'
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => {
                        setIsAddingPosition(false);
                        setNewPosition('');
                      }}
                    >
                      Annuler
                    </Button>
                  </div>
                </form>
              )}

              {positions.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  Aucun poste configuré.
                </div>
              ) : (
                <ul className="space-y-2 max-h-[420px] overflow-y-auto pr-2">
                  {positions.map((position) => (
                    <li
                      key={position.id}
                      className="p-3 border rounded-md text-sm font-medium"
                    >
                      {position.name}
                      <span className="block text-xs text-muted-foreground">
                        {position.structure_id ? structures.find(s=>s.id===position.structure_id)?.name||'Structure affectée' : 'Toutes les structures'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}

