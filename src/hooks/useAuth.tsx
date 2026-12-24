
import {
  createContext,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from 'react';

import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { Database } from '@/integrations/supabase/types';
import { PushNotificationService } from '@/services/pushNotifications';
import { useLocation } from 'react-router-dom'
import { isYaoundeLead } from '@/lib/positions'
import { useQuery } from '@tanstack/react-query'

export type AppRole =
  Database['public']['Enums']['employee_role'];

export interface EmployeeWorkSchedule {
  id: string;
  name: string;
  code?: string | null;
  work_start: string;
  work_end: string;
  grace_period_minutes?: number;
  color?: string | null;
  description?: string | null;
}

export interface Employee {
  id: string;
  auth_user_id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  structure_id: string | null;
  service_id: string | null;
  position_id: string | null;
  site_id: string | null;
  manager_id: string | null;
  work_schedule_id?: string | null;
  work_schedule?: EmployeeWorkSchedule | null;
  account_status: string;
  rejection_reason?: string | null;
  is_active: boolean;
  created_at: string;
  position_name?: string | null;
  structure_name?: string | null;
  structure_code?: string | null;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Employee | null;
  role: AppRole | null;
  isRhManager: boolean;
  isSuperAdmin: boolean;
  isManagerOrRh: boolean;
  loading: boolean;

  signIn: (
    email: string,
    password: string
  ) => Promise<{ error: Error | null }>;

  signUp: (
    structureId: string,
    email: string,
    password: string,
    firstName: string,
    lastName: string,
    phone: string
  ) => Promise<{ error: Error | null }>;

  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(
  undefined
);

/**
 * Nettoyage et normalisation d'un email.
 *
 * Supprime :
 * - espaces au début et à la fin
 * - espaces insécables
 * - retours à la ligne
 * - tabulations
 * - caractères Unicode invisibles
 *
 * Puis convertit l'adresse en minuscules.
 */
function normalizeEmail(email: string): string {
  return email
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Validation locale de l'email.
 *
 * Cette validation ne remplace pas celle de Supabase.
 * Elle permet simplement d'éviter d'envoyer une valeur
 * manifestement incorrecte à Supabase.
 */
function isValidEmail(email: string): boolean {
  if (!email) {
    return false;
  }

  if (email.length > 254) {
    return false;
  }

  /**
   * Format volontairement simple et compatible
   * avec les emails classiques utilisés par Supabase.
   */
  const emailRegex =
    /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

  return emailRegex.test(email);
}

/**
 * Transforme les erreurs Supabase en messages lisibles.
 */
function getAuthErrorMessage(
  error: unknown,
  defaultMessage: string
): string {
  if (!error) {
    return defaultMessage;
  }

  const authError = error as {
    message?: string;
    code?: string;
    status?: number;
  };

  const message = authError.message ?? '';

  if (
    message.toLowerCase().includes('invalid') &&
    message.toLowerCase().includes('email')
  ) {
    return 'L’adresse email saisie est considérée comme invalide. Vérifiez qu’elle ne contient pas d’espace ou de caractère invisible.';
  }

  if (
    message.toLowerCase().includes('already registered') ||
    message.toLowerCase().includes('already been registered') ||
    message.toLowerCase().includes('user already registered')
  ) {
    return 'Cette adresse email est déjà utilisée.';
  }

  if (
    message.toLowerCase().includes('password') &&
    message.toLowerCase().includes('weak')
  ) {
    return 'Le mot de passe est trop faible.';
  }

  if (
    message.toLowerCase().includes('email not confirmed')
  ) {
    return 'Votre adresse email n’a pas encore été confirmée.';
  }

  return message || defaultMessage;
}

export function AuthProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Employee | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(true);

  /**
   * Récupère l'employé connecté et son rôle.
   */
  const fetchProfileAndRole = async (userId: string) => {
    try {
      const [employeeRes, roleRes] = await Promise.all([
        supabase
          .from('employees')
          .select(`
            *,
            positions (
              id,
              name
            ),
            structures (
              id,
              name,
              code
            )
          `)
          .eq('auth_user_id', userId)
          .single(),

        supabase.rpc('current_employee_role'),
      ]);

      if (employeeRes.error) {
        console.error(
          'Erreur récupération employé:',
          employeeRes.error
        );
      } else if (employeeRes.data) {
        const raw = employeeRes.data as any;
        let posName = Array.isArray(raw.positions)
          ? raw.positions[0]?.name
          : raw.positions?.name;
        if(!posName && raw.position_id && raw.account_status==='active'){
          const lead=await supabase.rpc('is_yaounde_lead')
          if(lead.data===true) posName='Responsable Yaoundé'
        }
        const structName = Array.isArray(raw.structures)
          ? raw.structures[0]?.name
          : raw.structures?.name;

        let workSchedule: EmployeeWorkSchedule | null = null;
        if (raw.work_schedule_id) {
          try {
            const { data: schedData } = await (supabase as any)
              .from('magistere_work_schedules')
              .select('*')
              .eq('id', raw.work_schedule_id)
              .maybeSingle();
            if (schedData) {
              workSchedule = schedData as EmployeeWorkSchedule;
            }
          } catch (err) {
            console.warn('Could not load work schedule:', err);
          }
        }

        setProfile({
          ...raw,
          position_name: posName ?? null,
          structure_name: structName ?? null,
          structure_code: (Array.isArray(raw.structures) ? raw.structures[0] : raw.structures)?.code ?? null,
          work_schedule: workSchedule,
        } as Employee);
      }

      if (roleRes.error) {
        console.error(
          'Erreur récupération rôle:',
          roleRes.error
        );
      } else if (roleRes.data) {
        setRole(roleRes.data as AppRole);
      }
    } catch (error) {
      console.error(
        'Erreur lors de la récupération du profil et du rôle:',
        error
      );
    }
  };

  /**
   * Vérifie que l'utilisateur appartient bien
   * à la structure sélectionnée.
   */
  const verifyUserStructure = async (
    userId: string,
    selectedStructureId: string
  ): Promise<{
    valid: boolean;
    error: Error | null;
  }> => {
    const { data: employee, error } = await supabase
      .from('employees')
      .select('structure_id, is_active, account_status')
      .eq('auth_user_id', userId)
      .single();

    if (error) {
      console.error(
        'Erreur vérification structure:',
        error
      );

      return {
        valid: false,
        error: new Error(
          'Impossible de vérifier la structure de votre compte.'
        ),
      };
    }

    if (!employee) {
      return {
        valid: false,
        error: new Error(
          'Aucun profil employé associé à ce compte.'
        ),
      };
    }

    if (employee.account_status === 'pending') {
      return {
        valid: false,
        error: new Error(
          'Votre compte est en attente de validation.'
        ),
      };
    }

    if (employee.account_status === 'rejected') {
      return {
        valid: false,
        error: new Error(
          'Votre inscription a été refusée.'
        ),
      };
    }

    if (employee.account_status === 'suspended') {
      return {
        valid: false,
        error: new Error(
          'Votre compte a été suspendu.'
        ),
      };
    }

    if (!employee.is_active) {
      return {
        valid: false,
        error: new Error(
          'Votre compte est actuellement désactivé.'
        ),
      };
    }

    if (employee.structure_id !== selectedStructureId) {
      return {
        valid: false,
        error: new Error(
          'Ce compte appartient à une autre structure.'
        ),
      };
    }

    return {
      valid: true,
      error: null,
    };
  };

  /**
   * Gestion de la session Supabase.
   */
  useEffect(() => {
    let mounted = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(
      async (_event, currentSession) => {
        if (!mounted) {
          return;
        }

        setSession(currentSession);
        setUser(currentSession?.user ?? null);

        if (currentSession?.user) {
          await fetchProfileAndRole(currentSession.user.id);
        } else {
          setProfile(null);
          setRole(null);
        }

        if (mounted) {
          setLoading(false);
        }
      }
    );

    supabase.auth.getSession().then(
      async ({ data: { session: currentSession } }) => {
        if (!mounted) {
          return;
        }

        setSession(currentSession);
        setUser(currentSession?.user ?? null);

        if (currentSession?.user) {
          await fetchProfileAndRole(
            currentSession.user.id
          );
        }

        if (mounted) {
          setLoading(false);
        }
      }
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  /**
   * CONNEXION
   */
  const signIn = async (
    email: string,
    password: string
  ): Promise<{ error: Error | null }> => {
    try {
      const cleanEmail = normalizeEmail(email);

      if (!cleanEmail) {
        return {
          error: new Error(
            'Veuillez saisir votre adresse email.'
          ),
        };
      }

      if (!isValidEmail(cleanEmail)) {
        return {
          error: new Error(
            'Veuillez saisir une adresse email valide.'
          ),
        };
      }

      if (!password) {
        return {
          error: new Error(
            'Veuillez saisir votre mot de passe.'
          ),
        };
      }

      console.log(
        '[AUTH] Email de connexion:',
        JSON.stringify(cleanEmail)
      );

      const { data, error } =
        await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });

      if (error) {
        console.error(
          'Erreur Supabase Auth:',
          error
        );

        return {
          error: new Error(
            getAuthErrorMessage(
              error,
              'Impossible de vous connecter.'
            )
          ),
        };
      }

      if (!data.user) {
        return {
          error: new Error(
            'Utilisateur introuvable après authentification.'
          ),
        };
      }

      await fetchProfileAndRole(data.user.id);

      return {
        error: null,
      };
    } catch (error) {
      console.error(
        'Erreur inattendue lors de la connexion:',
        error
      );

      return {
        error:
          error instanceof Error
            ? error
            : new Error(
              'Une erreur inattendue est survenue.'
            ),
      };
    }
  };

  /**
   * INSCRIPTION
   */
  const signUp = async (
    structureId: string,
    email: string,
    password: string,
    firstName: string,
    lastName: string,
    phone: string
  ): Promise<{ error: Error | null }> => {
    try {
      /**
       * =====================================================
       * 1. NORMALISATION DES DONNÉES
       * =====================================================
       */

      const cleanEmail = normalizeEmail(email);
      const cleanFirstName = firstName.trim();
      const cleanLastName = lastName.trim();
      const cleanStructureId = structureId?.trim();

      /**
       * =====================================================
       * 2. VALIDATION
       * =====================================================
       */

      if (!cleanEmail) {
        return {
          error: new Error(
            'Veuillez saisir votre adresse email.'
          ),
        };
      }

      if (!isValidEmail(cleanEmail)) {
        console.error(
          '[AUTH SIGNUP] Email invalide avant Supabase:',
          JSON.stringify(cleanEmail)
        );

        return {
          error: new Error(
            'Veuillez saisir une adresse email valide.'
          ),
        };
      }

      if (!password) {
        return {
          error: new Error(
            'Veuillez saisir un mot de passe.'
          ),
        };
      }

      if (password.length < 6) {
        return {
          error: new Error(
            'Le mot de passe doit contenir au moins 6 caractères.'
          ),
        };
      }

      if (!cleanFirstName) {
        return {
          error: new Error(
            'Veuillez saisir votre prénom.'
          ),
        };
      }

      if (!cleanLastName) {
        return {
          error: new Error(
            'Veuillez saisir votre nom.'
          ),
        };
      }

      if (!cleanStructureId) {
        return {
          error: new Error(
            'Une structure doit être sélectionnée.'
          ),
        };
      }

      /**
       * =====================================================
       * 3. DEBUG
       * =====================================================
       *
       * JSON.stringify permet de détecter les caractères
       * invisibles ou les espaces inattendus.
       */

      console.log(
        '[AUTH SIGNUP] Données envoyées:',
        {
          email: JSON.stringify(cleanEmail),
          firstName: JSON.stringify(cleanFirstName),
          lastName: JSON.stringify(cleanLastName),
          structureId: JSON.stringify(cleanStructureId),
          passwordPresent: Boolean(password),
        }
      );

      /**
       * =====================================================
       * 4. CRÉATION DU COMPTE SUPABASE AUTH
       * =====================================================
       */

      const { data, error } =
        await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              first_name: cleanFirstName,
              last_name: cleanLastName,
              phone: phone.trim(),
              structure_id: cleanStructureId,
            },
          },
        });

      /**
       * =====================================================
       * 5. GESTION DE L'ERREUR SUPABASE
       * =====================================================
       */

      if (error) {
        console.error(
          '[AUTH SIGNUP] Erreur Supabase:',
          {
            message: error.message,
            status: error.status,
            name: error.name,
          }
        );

        if (
          error.status === 429 ||
          error.message
            ?.toLowerCase()
            .includes('rate limit')
        ) {
          return {
            error: new Error(
              'Trop de tentatives d’inscription. Veuillez patienter quelques minutes avant de réessayer.'
            ),
          };
        }

        return {
          error: new Error(
            getAuthErrorMessage(
              error,
              'Impossible de créer votre compte.'
            )
          ),
        };
      }
      /**
       * =====================================================
       * 6. VÉRIFICATION DU USER
       * =====================================================
       */

      if (!data.user) {
        return {
          error: new Error(
            'Le compte n’a pas pu être créé.'
          ),
        };
      }

      console.log(
        '[AUTH SIGNUP] Utilisateur créé:',
        data.user.id
      );

      /**
       * =====================================================
       * 7. CAS CONFIRMATION EMAIL
       * =====================================================
       *
       * Supabase peut créer le user sans session si la
       * confirmation email est obligatoire.
       */

      if (!data.session) {
        console.log(
          '[AUTH SIGNUP] Compte créé. Confirmation email nécessaire.'
        );
      }

      if (data.user) {
        await fetchProfileAndRole(data.user.id);
      }

      return {
        error: null,
      };
    } catch (error) {
      console.error(
        '[AUTH SIGNUP] Erreur inattendue:',
        error
      );

      return {
        error:
          error instanceof Error
            ? error
            : new Error(
              'Une erreur inattendue est survenue lors de l’inscription.'
            ),
      };
    }
  };

  /**
   * DÉCONNEXION
   */
  const signOut = async () => {
    try {
      // Unsubscribe from Push Notifications explicitly to clean up backend linking
      await PushNotificationService.unsubscribe();
      await supabase.auth.signOut();
    } catch (e) {
      console.error('Logout unsubscription failed: ', e);
    } finally {
      setUser(null);
      setSession(null);
      setProfile(null);
      setRole(null);
    }
  };

  const refreshProfile = async () => {
    if (user?.id) {
      await fetchProfileAndRole(user.id);
    }
  };

  const normalizedPos = (profile?.position_name || '').toLowerCase().trim();
  const isSuperAdmin = Boolean(role === 'admin' && profile?.is_active &&
    profile.account_status === 'active' && profile.auth_user_id === user?.id &&
    user?.app_metadata?.sygopia_super_admin === true)
  const isRhManager = role !== 'admin' && Boolean(
    normalizedPos === 'responsable rh' ||
    normalizedPos === 'rh responsable' ||
    normalizedPos.includes('responsable rh') ||
    normalizedPos.includes('rh responsable') ||
    (normalizedPos.includes('responsable') && normalizedPos.includes('rh')) ||
    normalizedPos === 'responsable des ressources humaines' ||
    normalizedPos.includes('ressources humaines') ||
    normalizedPos === 'drh'
  );
  const isManagerOrRh = Boolean(
    role === 'manager' || role === 'admin' || isRhManager
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        role,
        isRhManager,
        isManagerOrRh,
        isSuperAdmin,
        loading,
        signIn,
        signUp,
        signOut,
        refreshProfile,
      }}
    >
      {isSuperAdmin || (profile?.is_active && profile.account_status==='active' && isYaoundeLead(profile.position_name)) ? <AdminScope key={user?.id}>{children}</AdminScope> : children}
    </AuthContext.Provider>
  );
}

function AdminScope({children}:{children:ReactNode}) {
  const auth=useAuth()
  const {pathname}=useLocation()
  const [selected,setSelected]=useState('')
  const regional=!auth.isSuperAdmin && isYaoundeLead(auth.profile?.position_name)
  const access=useQuery({
    queryKey:['regional-manager',auth.user?.id],enabled:regional,retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc('yaounde_manager_enabled')
      if(error) throw error
      return data===true
    }
  })
  const {data:structures=[]}=useQuery({
    queryKey:['admin-structures',auth.user?.id,regional],
    queryFn:async()=>{
      const {data,error}=await supabase.from('structures').select('id,name,code').order('name')
      if(error)throw error
      return regional ? data.filter(s=>['das-sarl','magistere'].includes(s.code?.trim().toLowerCase())) : data
    }
  })
  const fixed=pathname==='/dassarl'?'das-sarl':pathname==='/magistere'?'magistere':''
  const selectable=['/manager/sites','/dashboard/manager','/reports/manager','/manager/attendance'].includes(pathname) ||
    (regional ? pathname==='/employees' : pathname==='/reports/admin')
  const managerPage=selectable || fixed || (regional && pathname.startsWith('/employees/'))
  if(!managerPage)return <>{children}</>
  if(regional && !access.data) return <div className="p-8">{access.isPending?'Vérification du périmètre…':'Accès manager indisponible. Vérifiez la mise à jour SQL Manager Yaoundé.'} <a href="/yaounde">Retour à Yaoundé</a></div>
  const org=structures.find(s=>fixed?s.code?.toLowerCase()===fixed:s.id===(selected||auth.profile?.structure_id))
  if(fixed && !org)return <div className="p-8">Chargement de la structure… <a href="/dashboard">Retour au tableau de bord</a></div>
  if(regional && !org)return <div className="p-8">Structure régionale indisponible. <a href="/yaounde">Retour à Yaoundé</a></div>
  const profile=org && auth.profile?{...auth.profile,structure_id:org.id,structure_name:org.name,structure_code:org.code}:auth.profile
  return <AuthContext.Provider key={profile?.structure_id} value={{...auth,profile,...(regional?{role:'manager' as const,isManagerOrRh:true}:{})}}>
    {selectable && <label className="flex items-center justify-center gap-3 bg-slate-100 p-2 text-sm text-slate-900">
      {regional?'Manager Yaoundé · Structure':'Structure de gestion'}
      <select className="rounded border bg-white p-1" value={profile?.structure_id||''} onChange={e=>setSelected(e.target.value)}>
        {structures.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>}
    {children}
  </AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error(
      'useAuth must be used within AuthProvider'
    );
  }

  return context;
}
