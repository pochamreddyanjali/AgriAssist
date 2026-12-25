import AdminGovernmentSchemes from "./pages/AdminGovernmentSchemes";
import AdminDashboard from "./pages/AdminDashboard";
import { useAdminAccess } from "./context/useAdminAccess";
import { useSyncExternalStore } from "react";
import { BrowserRouter, Navigate, Outlet, Routes, Route } from "react-router-dom";

import Register from "./pages/Register";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import GovernmentSchemes from "./pages/GovernmentSchemes";
import Weather from "./pages/Weather";

import CommunityDashboard from "./pages/CommunityDashboard";
import FinanceDashboard from "./pages/FinanceDashboard";
import CropManagement from "./pages/CropManagement";
import FarmingActivities from "./pages/FarmingActivities";
import Reminders from "./pages/Reminders";
import Notifications from "./pages/Notifications";
import { NotificationProvider } from "./context/NotificationContext";
import { addAuthenticationChangeListener } from "./context/notificationAuth";

const getSessionToken = () => localStorage.getItem("token");

function RequireAuthentication() {
  const token = useSyncExternalStore(
    addAuthenticationChangeListener,
    getSessionToken
  );

  return token ? <Outlet /> : <Navigate to="/login" replace />;
}

function RequireAdmin() {
  const {status, retry} = useAdminAccess();
  if (status === "allowed") return <Outlet />;
  if (status === "denied") return <Navigate to="/dashboard" replace />;
  return <main className="dash">{status === "error"
    ? <div role="alert">Unable to check administrator access. <button className="dash-logout" onClick={retry}>Retry</button></div>
    : <p role="status">Checking administrator access…</p>}</main>;
}

function App() {
  return (
    <NotificationProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/weather" element={<Weather />} />
          <Route path="/" element={<Register />} />
          <Route path="/login" element={<Login />} />
          <Route element={<RequireAuthentication />}>
            <Route element={<RequireAdmin />}>
              <Route path="/admin/government-schemes" element={<AdminGovernmentSchemes />} />
              <Route path="/admin/dashboard" element={<AdminDashboard />} />
            </Route>
            <Route path="/community" element={<CommunityDashboard />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/government-schemes" element={<GovernmentSchemes />} />
            <Route path="/crops" element={<CropManagement />} />
            <Route path="/activities" element={<FarmingActivities />} />
            <Route path="/finance" element={<FinanceDashboard />} />
            <Route path="/reminders" element={<Reminders />} />
            <Route path="/notifications" element={<Notifications />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </NotificationProvider>
  );
}

export default App;
