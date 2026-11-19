import { useEffect } from 'react';
import DashboardLayout from '@/components/DashboardLayout';
import { useAuth } from '@/hooks/useAuth';
import { Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export default function Dashboard() {
  const { role, profile, isRhManager, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (loading) return;

    if (profile?.account_status === 'pending') {
      navigate('/dashboard/employee', { replace: true });
      return;
    }

    if (role) {
      if (isRhManager) {
        navigate('/dashboard/manager', { replace: true });
      } else {
        navigate('/dashboard/' + role, { replace: true });
      }
    } else if (profile) {
      // Si un profil existe sans rôle explicite, diriger vers l'espace employé
      navigate('/dashboard/employee', { replace: true });
    }
  }, [role, profile, isRhManager, loading, navigate]);

  return (
    <DashboardLayout>
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Redirection vers votre espace...</p>
        </div>
      </div>
    </DashboardLayout>
  );
}
