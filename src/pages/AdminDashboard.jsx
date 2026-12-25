import { Link } from "react-router-dom";
import DashboardShell from "../components/DashboardShell";
import "./AdminDashboard.css";

export default function AdminDashboard() {
  return <DashboardShell>
    <header className="dash-hero">
      <div className="dash-hero-content">
        <span className="dash-pill">Administration</span>
        <h1>Admin Dashboard</h1>
        <p>Your workspace for AgriAssist administration.</p>
      </div>
    </header>
    <main className="dash-section">
      <Link className="dash-logout" to="/dashboard">← Farmer Dashboard</Link>
      <div className="dash-section-head"><h2>Management tools</h2></div>
      <div className="dash-grid">
        <Link to="/admin/government-schemes" className="dash-card dash-card--finance">
          <div className="dash-card-top"><span className="dash-card-icon" aria-hidden="true">🏛️</span></div>
          <h3>Government Schemes</h3>
          <p>Prepare records and review official information before publication.</p>
        <span className="dash-card-cta">Manage schemes &rarr;</span>
        </Link>
      </div>
    </main>
  </DashboardShell>;
}
