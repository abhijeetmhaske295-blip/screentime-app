
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AppWindow,
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  Code2,
  Coffee,
  Gamepad2,
  Globe,
  LayoutDashboard,
  Monitor,
  Moon,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  Target,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import "./App.css";

const API = "http://127.0.0.1:8000";
const DAILY_LIMIT_MINUTES = 240;

type Theme = "light" | "dark";

type AppUsage = {
  app_name: string;
  seconds: number;
};

type DailyTotal = {
  usage_date: string;
  total_seconds: number;
};

type Stats = {
  date: string;
  total_seconds: number;
  total_minutes: number;
  applications: AppUsage[];
};

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);

  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function friendlyName(name: string): string {
  return name.replace(/\.exe$/i, "").replace(/[-_]/g, " ");
}

function getAppIcon(name: string) {
  const app = name.toLowerCase();

  if (app.includes("chrome") || app.includes("firefox") || app.includes("msedge")) {
    return Globe;
  }
  if (app.includes("code") || app.includes("idea") || app.includes("notepad")) {
    return Code2;
  }
  if (app.includes("game") || app.includes("steam") || app.includes("riot")) {
    return Gamepad2;
  }
  if (app.includes("explorer") || app.includes("window")) {
    return Monitor;
  }
  if (app.includes("spotify") || app.includes("music")) {
    return Activity;
  }

  return AppWindow;
}

function formatDay(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
  });
}

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem("screen-time-theme");

    if (saved === "light" || saved === "dark") {
      return saved;
    }

    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function App() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [daily, setDaily] = useState<DailyTotal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [activeNav, setActiveNav] = useState("Overview");
  const [limitMinutes, setLimitMinutes] = useState(DAILY_LIMIT_MINUTES);
  const [showSettings, setShowSettings] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  const toggleTheme = () => {
    setTheme((current) => {
      const next = current === "light" ? "dark" : "light";

      try {
        localStorage.setItem("screen-time-theme", next);
      } catch {
        // Theme switching remains available without browser storage.
      }

      return next;
    });
  };

  const loadData = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);

    try {
      const [statsResponse, dailyResponse] = await Promise.all([
        fetch(`${API}/stats`),
        fetch(`${API}/stats/daily?days=7`),
      ]);

      if (!statsResponse.ok || !dailyResponse.ok) {
        throw new Error("The backend returned an error.");
      }

      const statsData: Stats = await statsResponse.json();
      const dailyData: { days: DailyTotal[] } = await dailyResponse.json();

      setStats(statsData);
      setDaily(dailyData.days ?? []);
      setError("");
      setLastUpdated(new Date());
    } catch {
      setError(
        "Can't connect to your tracker. Make sure the Python backend is running on port 8000."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();

    const timer = window.setInterval(() => {
      void loadData();
    }, 10000);

    return () => window.clearInterval(timer);
  }, [loadData]);

  const applications = stats?.applications ?? [];
  const totalSeconds = stats?.total_seconds ?? 0;
  const limitSeconds = limitMinutes * 60;
  const limitPercent =
    limitSeconds > 0
      ? Math.min((totalSeconds / limitSeconds) * 100, 100)
      : 0;

  const chartData = useMemo(() => {
    const today = new Date();
    const byDate = new Map(
      daily.map((item) => [item.usage_date, item.total_seconds])
    );

    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(today);
      day.setDate(today.getDate() - (6 - index));

      const dateKey = [
        day.getFullYear(),
        String(day.getMonth() + 1).padStart(2, "0"),
        String(day.getDate()).padStart(2, "0"),
      ].join("-");

      const seconds = byDate.get(dateKey) ?? 0;

      return {
        date: dateKey,
        day: formatDay(dateKey),
        hours: Number((seconds / 3600).toFixed(2)),
        display: formatDuration(seconds),
      };
    });
  }, [daily]);

  const weeklyTotal = daily.reduce(
    (sum, item) => sum + item.total_seconds,
    0
  );
  const averageDaily = weeklyTotal / 7;
  const topApp = applications[0];

  const displayDate = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const light = theme === "light";
  const chartText = light ? "#777469" : "#A09D92";
  const chartGrid = light ? "#E7E2D5" : "#303030";
  const chartLine = light ? "#000000" : "#FFFDF2";
  const tooltipBg = light ? "#FFFDF2" : "#111111";
  const tooltipBorder = light ? "#E7E2D5" : "#333333";

  return (
    <div className="app-shell" data-theme={theme}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Activity size={21} />
          </div>
          <div>
            <div className="brand-name">
              screen<span>time</span>
            </div>
            <div className="brand-caption">PERSONAL ANALYTICS</div>
          </div>
        </div>

        <div className="side-label">WORKSPACE</div>

        <nav className="navigation" aria-label="Main navigation">
          <button
            className={`nav-item ${activeNav === "Overview" ? "active" : ""}`}
            onClick={() => setActiveNav("Overview")}
          >
            <LayoutDashboard size={18} />
            <span>Overview</span>
          </button>

          <button
            className={`nav-item ${activeNav === "Applications" ? "active" : ""}`}
            onClick={() => setActiveNav("Applications")}
          >
            <AppWindow size={18} />
            <span>Applications</span>
          </button>

          <button
            className={`nav-item ${activeNav === "Insights" ? "active" : ""}`}
            onClick={() => setActiveNav("Insights")}
          >
            <TrendingUp size={18} />
            <span>Insights</span>
          </button>
        </nav>

        <div className="side-label tools-label">PREFERENCES</div>

        <button
          className={`nav-item ${showSettings ? "active" : ""}`}
          onClick={() => setShowSettings((value) => !value)}
        >
          <Settings2 size={18} />
          <span>Settings</span>
        </button>

        <div className="sidebar-spacer" />

        <button
          type="button"
          className="theme-toggle"
          onClick={toggleTheme}
          aria-label={`Switch to ${light ? "dark" : "light"} mode`}
          aria-pressed={!light}
        >
          <span className="theme-toggle-icon" aria-hidden="true">
            {light ? <Sun size={18} /> : <Moon size={18} />}
          </span>

          <span className="theme-toggle-copy">
            <strong>{light ? "Light mode" : "Dark mode"}</strong>
            <small>{light ? "A little sunshine" : "A quieter mood"}</small>
          </span>

          <span className={`theme-toggle-track ${light ? "" : "is-dark"}`}>
            <span className="theme-toggle-thumb" />
          </span>
        </button>

        <div className="privacy-card">
          <div className="privacy-icon">
            <ShieldCheck size={18} />
          </div>
          <div className="privacy-title">Your data, your PC.</div>
          <p>Usage data is stored locally on your computer.</p>
          <div className="privacy-status">
            <span />
            LOCAL TRACKING
          </div>
        </div>

        <div className="sidebar-footer">
          <div className="avatar">ST</div>
          <div className="profile-info">
            <strong>My workspace</strong>
            <span>Personal device</span>
          </div>
          <span className="online-dot" />
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="crumb-slash">/</span>
            <strong>{activeNav}</strong>
          </div>

          <div className="topbar-actions">
            <div className="live-indicator">
              <span />
              TRACKER ACTIVE
            </div>

            <button
              className={`icon-button ${refreshing ? "spinning" : ""}`}
              aria-label="Refresh statistics"
              title="Refresh statistics"
              onClick={() => void loadData(true)}
              disabled={refreshing}
            >
              <RefreshCw size={16} />
            </button>

            <button
              className="settings-button"
              onClick={() => setShowSettings((value) => !value)}
            >
              <Settings2 size={16} />
              Settings
            </button>
          </div>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <div className="eyebrow">
                <span className="eyebrow-mark">✳</span>
                YOUR DIGITAL WELLNESS
              </div>

              <h1>
                Your time, <span>in focus.</span>
              </h1>

              <p className="welcome-subtitle">
                A clearer picture of how you spend your time on your PC.
              </p>

              <div className="date-line">
                <Clock3 size={14} />
                {displayDate}
              </div>
            </div>

            <div className="welcome-decoration" aria-hidden="true">
              <div className="decor-orbit orbit-one" />
              <div className="decor-orbit orbit-two" />
              <div className="decor-core">
                <Clock3 size={28} />
              </div>
            </div>
          </section>

          {error && (
            <div className="error-banner" role="alert">
              <span className="error-indicator" />
              <div>
                <strong>Backend connection unavailable</strong>
                <p>{error}</p>
              </div>
              <button onClick={() => void loadData(true)}>Try again</button>
            </div>
          )}

          {showSettings && (
            <section className="settings-panel">
              <div>
                <strong>
                  <Target size={18} />
                  Daily screen-time goal
                </strong>
                <p>Choose a personal limit for your daily usage.</p>
              </div>

              <label className="limit-select">
                <span className="sr-only">Daily screen-time limit</span>
                <select
                  value={limitMinutes}
                  onChange={(event) =>
                    setLimitMinutes(Number(event.target.value))
                  }
                >
                  <option value={120}>2 hours</option>
                  <option value={180}>3 hours</option>
                  <option value={240}>4 hours</option>
                  <option value={300}>5 hours</option>
                  <option value={360}>6 hours</option>
                  <option value={480}>8 hours</option>
                </select>
              </label>
            </section>
          )}

          {activeNav === "Insights" && (
            <section className="insights-banner">
              <div className="insights-mark">✳</div>
              <div>
                <strong>Your weekly snapshot</strong>
                <p>
                  You've tracked {formatDuration(weeklyTotal)} over the last
                  seven days, averaging {formatDuration(averageDaily)} per day.
                </p>
              </div>
            </section>
          )}

          <section className="stats-grid" aria-label="Today's statistics">
            <article className="stat-card featured-stat">
              <div className="stat-top">
                <div className="stat-icon">
                  <Clock3 size={19} />
                </div>
                <span className="stat-tag">TODAY</span>
              </div>
              <div className="stat-label">Total screen time</div>
              <div className="stat-value">
                {loading && !stats ? "—" : formatDuration(totalSeconds)}
              </div>
              <div className="stat-foot">
                <Activity size={14} />
                Tracked across your active apps
              </div>
            </article>

            <article className="stat-card">
              <div className="stat-top">
                <div className="stat-icon">
                  <AppWindow size={19} />
                </div>
                <span className="stat-neutral">MONITORED</span>
              </div>
              <div className="stat-label">Active applications</div>
              <div className="stat-value">
                {loading && !stats ? "—" : applications.length}
              </div>
              <div className="stat-foot">
                <span className="mini-mark">↗</span>
                Unique apps recorded today
              </div>
            </article>

            <article className="stat-card">
              <div className="stat-top">
                <div className="stat-icon">
                  <Target size={19} />
                </div>
                <span className="stat-neutral">DAILY GOAL</span>
              </div>
              <div className="stat-value">
                {Math.round(limitPercent)}
                <span className="value-unit">%</span>
              </div>
              <div className="stat-label">Of your daily limit used</div>
              <div
                className="progress-track"
                role="progressbar"
                aria-label="Daily screen-time goal"
                aria-valuenow={Math.round(limitPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="progress-fill"
                  style={{ width: `${limitPercent}%` }}
                />
              </div>
              <div className="stat-foot">
                {totalSeconds >= limitSeconds
                  ? "Daily goal reached"
                  : `${formatDuration(limitSeconds - totalSeconds)} remaining`}
              </div>
            </article>

            <article className="stat-card">
              <div className="stat-top">
                <div className="stat-icon">
                  <TrendingUp size={19} />
                </div>
                <span className="stat-neutral">TOP APP</span>
              </div>
              <div className="stat-value top-app-value">
                {topApp ? friendlyName(topApp.app_name) : "—"}
              </div>
              <div className="stat-label">Most-used application</div>
              <div className="stat-foot">
                {topApp
                  ? `${formatDuration(topApp.seconds)} today`
                  : "Usage will appear as you work"}
              </div>
            </article>
          </section>

          <section className="content-grid">
            <article className="panel chart-panel">
              <div className="panel-header">
                <div>
                  <div className="panel-kicker">ACTIVITY OVERVIEW</div>
                  <h2>Your weekly rhythm</h2>
                  <p>Daily screen time over the last seven days</p>
                </div>
                <div className="chart-legend">
                  <span />
                  Screen time
                </div>
              </div>

              <div className="chart-summary">
                <div>
                  <strong>{formatDuration(weeklyTotal)}</strong>
                  <span>Total this week</span>
                </div>
                <div className="chart-summary-divider" />
                <div>
                  <strong className="average-value">
                    {formatDuration(averageDaily)}
                  </strong>
                  <span>Daily average</span>
                </div>
              </div>

              <div className="chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 12, right: 8, left: -20, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="usageGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor={chartLine}
                          stopOpacity={0.16}
                        />
                        <stop
                          offset="95%"
                          stopColor={chartLine}
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>

                    <CartesianGrid
                      stroke={chartGrid}
                      strokeDasharray="3 5"
                      vertical={false}
                    />

                    <XAxis
                      dataKey="day"
                      tick={{ fill: chartText, fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      dy={10}
                    />

                    <YAxis
                      tick={{ fill: chartText, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value: number) => `${value}h`}
                    />

                    <Tooltip
                      contentStyle={{
                        background: tooltipBg,
                        border: `1px solid ${tooltipBorder}`,
                        borderRadius: 10,
                        color: chartLine,
                        fontSize: 12,
                      }}
                      labelStyle={{
                        color: chartText,
                        marginBottom: 4,
                      }}
                      formatter={(_value, _name, item) => [
                        item.payload.display,
                        "Screen time",
                      ]}
                      labelFormatter={(_label, payload) =>
                        payload?.[0]?.payload?.date ?? ""
                      }
                    />

                    <Area
                      type="monotone"
                      dataKey="hours"
                      stroke={chartLine}
                      strokeWidth={2}
                      fill="url(#usageGradient)"
                      activeDot={{
                        r: 5,
                        fill: chartLine,
                        stroke: tooltipBg,
                        strokeWidth: 2,
                      }}
                      dot={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div className="chart-note">
                <span />
                Data refreshes automatically every 10 seconds
              </div>
            </article>

            <article className="panel goal-panel">
              <div className="panel-header">
                <div>
                  <div className="panel-kicker">PERSONAL GOAL</div>
                  <h2>Daily balance</h2>
                  <p>Make your screen time count</p>
                </div>
                <div className="panel-heading-icon">
                  <Target size={19} />
                </div>
              </div>

              <div className="goal-ring-wrap">
                <svg
                  className="goal-ring"
                  viewBox="0 0 200 200"
                  role="img"
                  aria-label={`${Math.round(limitPercent)} percent of daily limit used`}
                >
                  <circle
                    cx="100"
                    cy="100"
                    r="78"
                    className="ring-track"
                  />
                  <circle
                    cx="100"
                    cy="100"
                    r="78"
                    className="ring-progress"
                    strokeDasharray={`${2 * Math.PI * 78}`}
                    strokeDashoffset={`${
                      2 * Math.PI * 78 * (1 - limitPercent / 100)
                    }`}
                  />
                </svg>

                <div className="ring-center">
                  <div className="ring-icon">
                    <Clock3 size={18} />
                  </div>
                  <strong>
                    {Math.round(limitPercent)}
                    <span>%</span>
                  </strong>
                  <span className="ring-caption">OF DAILY GOAL</span>
                </div>
              </div>

              <div className="goal-details">
                <div>
                  <span className="detail-dot" />
                  <span>Used today</span>
                  <strong>{formatDuration(totalSeconds)}</strong>
                </div>
                <div>
                  <span className="detail-dot muted-dot" />
                  <span>Daily goal</span>
                  <strong>{formatDuration(limitSeconds)}</strong>
                </div>
                <div className="goal-remaining">
                  <span>
                    {totalSeconds >= limitSeconds
                      ? "You've reached your goal"
                      : "Time remaining"}
                  </span>
                  <strong>
                    {formatDuration(Math.max(0, limitSeconds - totalSeconds))}
                  </strong>
                </div>
              </div>

              <button
                className="goal-button"
                onClick={() => setShowSettings(true)}
              >
                Adjust daily goal
                <ArrowUpRight size={15} />
              </button>
            </article>
          </section>

          <section className="panel apps-panel">
            <div className="panel-header apps-header">
              <div>
                <div className="panel-kicker">APP BREAKDOWN</div>
                <h2>
                  {activeNav === "Applications"
                    ? "All applications"
                    : "Where your time goes"}
                </h2>
                <p>Applications ranked by today's recorded usage</p>
              </div>

              <button
                className="view-all"
                onClick={() => setActiveNav("Applications")}
              >
                View all
                <ArrowUpRight size={14} />
              </button>
            </div>

            {applications.length > 0 ? (
              <div className="apps-list">
                {(activeNav === "Applications"
                  ? applications
                  : applications.slice(0, 5)
                ).map((app) => {
                  const Icon = getAppIcon(app.app_name);
                  const percentage =
                    totalSeconds > 0
                      ? (app.seconds / totalSeconds) * 100
                      : 0;

                  return (
                    <div className="app-row" key={app.app_name}>
                      <div className="app-icon">
                        <Icon size={18} />
                      </div>
                      <div className="app-info">
                        <div className="app-name">
                          {friendlyName(app.app_name)}
                        </div>
                        <div className="app-bar-track">
                          <div
                            className="app-bar-fill"
                            style={{ width: `${percentage}%` }}
                          />
                        </div>
                      </div>
                      <div className="app-percentage">
                        {Math.round(percentage)}%
                      </div>
                      <div className="app-duration">
                        {formatDuration(app.seconds)}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state">
                <div className="empty-icon">
                  <Coffee size={24} />
                </div>
                <strong>
                  {loading ? "Loading your activity..." : "Your activity starts here"}
                </strong>
                <p>
                  {error
                    ? "Start the Python backend, then refresh this page."
                    : "Use your PC while the tracker is running. Your application usage will appear here."}
                </p>
                {!loading && (
                  <button
                    className="empty-refresh"
                    onClick={() => void loadData(true)}
                  >
                    <RefreshCw size={14} />
                    Refresh activity
                  </button>
                )}
              </div>
            )}

            {applications.length > 0 && (
              <div className="apps-footer">
                <span>
                  <span className="footer-dot" />
                  Tracking {applications.length} application
                  {applications.length === 1 ? "" : "s"}
                </span>
                <span>
                  Sorted by usage
                  <ArrowDownRight size={13} />
                </span>
              </div>
            )}
          </section>

          <footer className="page-footer">
            <div className="footer-brand">
              <Activity size={14} />
              screentime <span>v1.0</span>
            </div>
            <div className="footer-status">
              <span />
              Local tracking enabled
            </div>
            <div className="last-updated">
              {lastUpdated
                ? `Updated ${lastUpdated.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`
                : "Waiting for tracker"}
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}

export default App;
