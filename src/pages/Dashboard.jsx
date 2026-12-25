import { Link } from "react-router-dom";
import DashboardShell from "../components/DashboardShell";
import { useAdminAccess } from "../context/useAdminAccess";

function getUserName() {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.name || null;
  } catch {
    return null;
  }
}

function Dashboard() {
  const userName = getUserName();
  const { status } = useAdminAccess();
  return (
    <DashboardShell>
        {status === "allowed" && <Link className="dash-logout" to="/admin/dashboard">Admin Dashboard →</Link>}
        <header className="dash-hero">
          <div className="dash-hero-content">
            <span className="dash-pill">Smart Farming Hub</span>
            <h1>
              {userName ? `Welcome back, ${userName}` : "Welcome to AgriAssist"}
            </h1>
            <p>
              Check real-time local weather advisories and connect with fellow
              farmers across the community.
            </p>
          </div>
        </header>

        <section className="dash-section" aria-labelledby="dash-tools-title">
          <div className="dash-section-head">
            <h2 id="dash-tools-title">Your Tools</h2>
            <p>Select a workspace to get started</p>
          </div>

          <div className="dash-grid">
            <Link to="/weather" className="dash-card dash-card--weather">
              <div className="dash-card-top">
                <div className="dash-card-icon dash-card-icon--weather">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 3v1.5M4.2 6.2l1 1M19.8 6.2l-1 1M3 12h1.5" />
                    <path d="M8 12a4 4 0 0 1 7.2-2.4" />
                    <path d="M7 20a3.5 3.5 0 0 1-.4-6.98A5 5 0 0 1 16.2 12.5 3.75 3.75 0 0 1 16.5 20H7z" />
                  </svg>
                </div>
                <span className="dash-card-badge">Live Forecast</span>
              </div>

              <h3>Weather &amp; Advisory</h3>
              <p>
                Current field conditions, rain probability, and a 5-day forecast
                tailored for farm planning.
              </p>

              <span className="dash-card-cta">
                View forecast
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </Link>

            <Link to="/community" className="dash-card dash-card--community">
              <div className="dash-card-top">
                <div className="dash-card-icon dash-card-icon--community">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <span className="dash-card-badge">Forum</span>
              </div>

              <h3>Farmer Community</h3>
              <p>
                Share crop updates, upload field photos or videos, and discuss
                solutions with other farmers.
              </p>

              <span className="dash-card-cta">
                Open community
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </Link>

            <Link to="/finance" className="dash-card dash-card--finance">
              <div className="dash-card-top">
                <div className="dash-card-icon dash-card-icon--community">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                  </svg>
                </div>
                <span className="dash-card-badge">Finance</span>
              </div>

              <h3>Expenses &amp; Profit/Loss</h3>
              <p>
                Track cultivation expenses, record crop sales, and monitor net
                profit across seasons.
              </p>

              <span className="dash-card-cta">
                Open finance
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </Link>

            <Link to="/crops" className="dash-card dash-card--finance">
              <div className="dash-card-top">
                <div className="dash-card-icon dash-card-icon--community">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 21V10" />
                    <path d="M12 13c-5 0-8-2.5-8-7 5 0 8 2.5 8 7Z" />
                    <path d="M12 16c5 0 8-2.5 8-7-5 0-8 2.5-8 7Z" />
                  </svg>
                </div>
                <span className="dash-card-badge">Farm planning</span>
              </div>

              <h3>Crop Management</h3>
              <p>
                Register crops, follow their growth stages, and review their
                linked expenses and sales.
              </p>

              <span className="dash-card-cta">
                Manage crops
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </Link>

            <Link to="/activities" className="dash-card dash-card--finance">
              <div className="dash-card-top">
                <div className="dash-card-icon dash-card-icon--community">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M12 20V8" />
                    <path d="M8 12l4-4 4 4" />
                    <path d="M5 20h14" />
                  </svg>
                </div>
                <span className="dash-card-badge">Field operations</span>
              </div>
              <h3>Farming Activities</h3>
              <p>
                Record irrigation, fertilizer, pesticide, and harvest activities
                for your crops.
              </p>
              <span className="dash-card-cta">
                Open activities
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </Link>

            <Link to="/government-schemes" className="dash-card dash-card--finance">
              <div className="dash-card-top"><span className="dash-card-icon" aria-hidden="true">🏛️</span></div>
              <h3>Government Schemes</h3>
              <p>Explore published farm support and check official guidance for your state.</p>
              <span className="dash-card-cta">Browse schemes →</span>
            </Link>
            <Link to="/reminders" className="dash-card dash-card--finance">
              <div className="dash-card-top">
                <div className="dash-card-icon dash-card-icon--community">
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="5" width="18" height="16" rx="2" />
                    <path d="M16 3v4M8 3v4M3 10h18" />
                    <path d="m9 15 2 2 4-4" />
                  </svg>
                </div>
                <span className="dash-card-badge">Schedule</span>
              </div>
              <h3>Reminders</h3>
              <p>
                Plan upcoming farm tasks, set recurring schedules, and keep a
                history of completed work.
              </p>
              <span className="dash-card-cta">
                View reminders
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </span>
            </Link>
          </div>
        </section>
    </DashboardShell>
  );
}

export default Dashboard;
