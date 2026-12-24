import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { isYaoundeLead } from "@/lib/positions";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Attendance from "./pages/Attendance";
import Employees from "./pages/Employees";
import Yaounde from "./pages/Yaounde";

function DashboardEntry({children}:{children:React.ReactNode}) {
  const {profile,loading}=useAuth()
  if(loading) return null
  if(profile?.is_active && profile.account_status==='active' && isYaoundeLead(profile.position_name))
    return <Navigate to="/yaounde" replace/>
  return <>{children}</>
}
import EmployeeInfo from "./pages/EmployeeInfo";

import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";
import PWAInstallPrompt from "./components/pwa/PWAInstallPrompt";

import Dashadmin from "./pages/Dasboard/admin";
import Dashmanager from "./pages/Dasboard/manager";
import Dashemployer from "./pages/Dasboard/employer";
import ManagerSites from "./pages/Dasboard/ManagerSites";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";

import AdminReports from "./pages/Reports/Admin";
import ManagerReports from "./pages/Reports/Manager";
import EmployerReports from "./pages/Reports/Employer";
import ReportsRedirect from "./pages/Reports/ReportsRedirect";


import ManagerAttendanceReview from './pages/managerAttence';
import ResponsableSite from "./pages/Responsablesite";

import Profile from "./pages/profil";
import DasSarlPage from "./pages/DasSarlPage";
import MagisterePage from "./pages/MagisterePage";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <PWAInstallPrompt />
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/dashboard" element={<DashboardEntry><Dashboard /></DashboardEntry>} />
            <Route path="/profile" element={<Profile />} />

            <Route path="/dashboard/admin" element={<Dashadmin />} />
            <Route path="/dashboard/manager" element={<DashboardEntry><Dashmanager /></DashboardEntry>} />
            <Route path="/dashboard/employee" element={<DashboardEntry><Dashemployer /></DashboardEntry>} />
            <Route path="/manager/sites" element={<ManagerSites />} />

            <Route path="/responsablesite" element={<ResponsableSite />} />

            <Route path="/attendance" element={<Attendance />} />
            <Route path="/employees" element={<Employees />} />
            <Route path="/yaounde" element={<Yaounde />} />
            <Route path="/yaounde/personnel" element={<Yaounde />} />
            <Route path="/yaounde/demandes" element={<Yaounde />} />
            <Route path="/employees/:id" element={<EmployeeInfo />} />


            <Route path="/reports" element={<ReportsRedirect />} />
            <Route path="/reports/admin" element={<AdminReports />} />
            <Route path="/reports/manager" element={<ManagerReports />} />
            <Route path="/reports/employer" element={<EmployerReports />} />

            <Route path="/dassarl" element={<DasSarlPage />} />
            <Route path="/magistere" element={<MagisterePage />} />

            <Route path="/settings" element={<Settings />} />
            <Route path="/manager/attendance" element={<ManagerAttendanceReview />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
