import { useNavigate } from "react-router-dom";
import NotificationBell from "./NotificationBell";
import { notifyAuthenticationChanged } from "../context/notificationAuth";
import "../pages/Dashboard.css";

export default function DashboardShell({children}) {
  const navigate = useNavigate();

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const handleLogout = () => {
    if (!window.confirm("Log out of AgriAssist?")) return;

    localStorage.removeItem("token");
    localStorage.removeItem("user");
    notifyAuthenticationChanged();
    navigate("/login", { replace: true });
  };

  return (
    <div className="dash">
      <div className="dash-inner">
        <nav className="dash-nav" aria-label="Primary">
          <div className="dash-brand">
            <span className="dash-brand-mark" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
              </svg>
            </span>
            <span>AgriAssist</span>
          </div>
          <div className="dash-nav-actions">
            <button type="button" className="dash-logout" onClick={handleLogout}>
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M10 17l5-5-5-5M15 12H3m9-8h7a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-7" />
              </svg>
              Logout
            </button>
            <NotificationBell />
            <span className="dash-date">{today}</span>
          </div>
        </nav>

        {children}
      </div>
    </div>
  );
}
