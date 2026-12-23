
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AppWindow,
  ArrowUpRight,
  Clock3,
  Code2,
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
const DEFAULT_LIMIT = 240;

type Theme = "light" | "dark";
type Page = "Overview" | "Applications" | "Insights" | "Settings";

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

type AppCategory = "Focus" | "Browsing" | "Entertainment" | "Other";

const CATEGORY_STORAGE_KEY = "screentime_app_categories";
const CATEGORIES: AppCategory[] = ["Focus", "Browsing", "Entertainment", "Other"];

function defaultCategoryForApp(name: string): AppCategory {
  const app = name.toLowerCase();
  if (/code|terminal|powershell|cmd|pycharm|idea|notepad|word|excel|obsidian|notion|figma|iterm/.test(app)) {
    return "Focus";
  }
  if (/brave|chrome|msedge|firefox|safari|opera|arc/.test(app)) {
    return "Browsing";
  }
  if (/vlc|mpv|spotify|netflix|primevideo|steam|epicgames|discord|wmplayer|potplayer/.test(app)) {
    return "Entertainment";
  }
  return "Other";
}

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

  if (/chrome|firefox|msedge|browser/.test(app)) return Globe;
  if (/code|idea|notepad|visual studio/.test(app)) return Code2;
  if (/game|steam|riot/.test(app)) return Gamepad2;
  if (/explorer|window/.test(app)) return Monitor;
  if (/spotify|music/.test(app)) return Activity;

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

    if (saved === "light" || saved === "dark") return saved;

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
  const [activeNav, setActiveNav] = useState<Page>("Overview");
  const [limitMinutes, setLimitMinutes] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("screen-time-goal"));
      return Number.isFinite(saved) && saved >= 15 && saved <= 1440
        ? saved
        : DEFAULT_LIMIT;
    } catch {
      return DEFAULT_LIMIT;
    }
  });
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const toggleTheme = () => {
    setTheme((current) => {
      const next = current === "light" ? "dark" : "light";

      try {
        localStorage.setItem("screen-time-theme", next);
      } catch {
        // Theme still changes if storage is unavailable.
      }

      return next;
    });
  };

  useEffect(() => {
    fetch(`${API}/limits`).then((r) => r.ok ? r.json() : null).then((d) => {
      if (d && Number.isFinite(d.daily_limit_minutes)) {
        setLimitMinutes(d.daily_limit_minutes);
        try { localStorage.setItem("screen-time-goal", String(d.daily_limit_minutes)); } catch {}
      }
    }).catch(() => {});
  }, []);

  const changeGoal = (value: number) => {
    const clamped = Math.max(15, Math.min(1440, Math.round(value)));
    setLimitMinutes(clamped);

    try {
      localStorage.setItem("screen-time-goal", String(clamped));
    } catch {
      // The goal remains usable for this session.
    }
    fetch(`${API}/limits`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ daily_limit_minutes: clamped }) }).catch(() => {});
  };

  const loadData = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);

    try {
      const [statsResponse, dailyResponse] = await Promise.all([
        fetch(`${API}/stats`),
        fetch(`${API}/stats/daily?days=30`),
      ]);

      if (!statsResponse.ok || !dailyResponse.ok) {
        throw new Error("The backend returned an error.");
      }

      const statsData: Stats = await statsResponse.json();
      const dailyData: { days: DailyTotal[] } =
        await dailyResponse.json();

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

  const desktopApi = (window as unknown as {
    screenTimeDesktop?: {
      getAutoLaunch?: () => Promise<boolean>;
      setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
    };
  }).screenTimeDesktop;

  const [autoLaunch, setAutoLaunch] = useState(false);
  const autoLaunchSupported = Boolean(desktopApi?.getAutoLaunch && desktopApi?.setAutoLaunch);

  useEffect(() => {
    if (!desktopApi?.getAutoLaunch) return;
    desktopApi.getAutoLaunch().then((val) => setAutoLaunch(Boolean(val))).catch(() => {});
  }, []);

  async function toggleAutoLaunch() {
    if (!desktopApi?.setAutoLaunch) return;
    try {
      const next = await desktopApi.setAutoLaunch(!autoLaunch);
      setAutoLaunch(Boolean(next));
    } catch {
      // ignore IPC failure
    }
  }

  const [appCategories, setAppCategories] = useState<Record<string, AppCategory>>(() => {
    try {
      const raw = localStorage.getItem(CATEGORY_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, AppCategory>) : {};
    } catch {
      return {};
    }
  });

  function getCategory(appName: string): AppCategory {
    return appCategories[appName] ?? defaultCategoryForApp(appName);
  }

  function setAppCategory(appName: string, category: AppCategory) {
    setAppCategories((prev) => {
      const next = { ...prev, [appName]: category };
      try {
        localStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage failure
      }
      return next;
    });
  }

  const appsList = stats?.applications ?? [];
  const totalSecondsForCategories = appsList.reduce((sum, item) => sum + item.seconds, 0);
  const categoryTotals = CATEGORIES.map((cat) => {
    const secs = appsList
      .filter((item) => getCategory(item.app_name) === cat)
      .reduce((sum, item) => sum + item.seconds, 0);
    return {
      category: cat,
      seconds: secs,
      percent: totalSecondsForCategories > 0 ? Math.round((secs / totalSecondsForCategories) * 100) : 0,
    };
  });
  const focusPercent = categoryTotals.find((c) => c.category === "Focus")?.percent ?? 0;

  const dailyMap = new Map(daily.map((d) => [d.usage_date, d.total_seconds]));
  const heatmapDays = Array.from({ length: 30 }, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (29 - idx));
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const secs = dailyMap.get(iso) ?? 0;
    const ratio = limitSeconds > 0 ? secs / limitSeconds : 0;
    return { date: iso, seconds: secs, level: secs === 0 ? 0 : ratio <= 0.4 ? 1 : ratio <= 0.8 ? 2 : ratio <= 1 ? 3 : 4 };
  });

  let goalStreak = 0;
  for (let i = heatmapDays.length - 1; i >= 0; i--) {
    const day = heatmapDays[i];
    if (day.seconds > 0 && day.seconds <= limitSeconds) {
      goalStreak++;
    } else if (i < heatmapDays.length - 1) {
      break;
    }
  }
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
  const light = theme === "light";

  const chartText = light ? "#777469" : "#A09D92";
  const chartGrid = light ? "#E7E2D5" : "#303030";
  const chartLine = light ? "#000000" : "#FFFDF2";
  const tooltipBg = light ? "#FFFDF2" : "#111111";
  const tooltipBorder = light ? "#E7E2D5" : "#333333";

  const displayDate = new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const navigate = (page: Page) => {
    setActiveNav(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderChart = () => (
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
              labelStyle={{ color: chartText, marginBottom: 4 }}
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
  );

  const renderApplications = (showAll = true) => (
    <article className="panel apps-panel">
      <div className="panel-header apps-header">
        <div>
          <div className="panel-kicker">APP BREAKDOWN</div>
          <h2>{showAll ? "All applications" : "Where your time goes"}</h2>
          <p>Applications ranked by today's recorded usage</p>
        </div>

        {!showAll && (
          <button
            className="view-all"
            onClick={() => navigate("Applications")}
          >
            View all <ArrowUpRight size={14} />
          </button>
        )}
      </div>

      {applications.length > 0 ? (
        <div className="apps-list">
          {(showAll ? applications : applications.slice(0, 5)).map((app) => {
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
                  <div className="app-name app-name-row">
                    <span>{friendlyName(app.app_name)}</span>
                    <button
                      type="button"
                      className={`inline-cat-pill cat-pill-${getCategory(app.app_name).toLowerCase()}`}
                      title="Click to change category"
                      onClick={() => {
                        const cur = getCategory(app.app_name);
                        const next = CATEGORIES[(CATEGORIES.indexOf(cur) + 1) % CATEGORIES.length];
                        setAppCategory(app.app_name, next);
                      }}
                    >
                      {getCategory(app.app_name)}
                    </button>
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
          <div className="empty-icon coffee-steam-wrap">
            <svg className="coffee-steam-svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path className="steam-wisp w1" d="M8 2c0 1.5 1.5 2 1.5 3.5" />
              <path className="steam-wisp w2" d="M12 1.5c0 1.5 1.5 2 1.5 3.5" />
              <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
              <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
            </svg>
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
          <span>Sorted by usage</span>
        </div>
      )}
    </article>
  );

  const renderGoal = () => (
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
          <defs>
            <clipPath id="goalLiquidClip">
              <circle cx="100" cy="100" r="68" />
            </clipPath>
          </defs>
          <g clipPath="url(#goalLiquidClip)">
            <rect
              x="28"
              y={168 - (Math.min(100, Math.max(0, limitPercent)) / 100) * 136}
              width="144"
              height="144"
              className="goal-liquid-fill"
            />
          </g>
          <circle cx="100" cy="100" r="78" className="ring-track" />
          <circle
            cx="100"
            cy="100"
            r="78"
            className="ring-progress"
            strokeDasharray={`${2 * Math.PI * 78}`}
            strokeDashoffset={`${2 * Math.PI * 78 * (1 - limitPercent / 100)}`}
          />
        </svg>

        <div className="ring-center">
          <div className={`ring-icon ${error ? "" : "is-live"}`}>
            <svg className="goal-clock-svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <line className="goal-hand" x1="12" y1="12" x2="12" y2="7" />
              <line x1="12" y1="12" x2="15" y2="14" />
            </svg>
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

      <button className="goal-button" onClick={() => navigate("Settings")}>
        Adjust daily goal <ArrowUpRight size={15} />
      </button>
    </article>
  );

  return (
    <div className="app-shell" data-theme={theme}>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon" title="Screen Time">
            <svg className="brand-clock" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <line className="clock-hour" x1="12" y1="12" x2="12" y2="8" />
              <line className="clock-min" x1="12" y1="12" x2="15.5" y2="12" />
            </svg>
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
            className={`nav-item nav-overview ${activeNav === "Overview" ? "active" : ""}`}
            onClick={() => navigate("Overview")}
            aria-current={activeNav === "Overview" ? "page" : undefined}
          >
            <LayoutDashboard size={18} />
            <span>Overview</span>
          </button>

          <button
            className={`nav-item nav-apps ${activeNav === "Applications" ? "active" : ""}`}
            onClick={() => navigate("Applications")}
            aria-current={activeNav === "Applications" ? "page" : undefined}
          >
            <AppWindow size={18} />
            <span>Applications</span>
          </button>

          <button
            className={`nav-item nav-insights ${activeNav === "Insights" ? "active" : ""}`}
            onClick={() => navigate("Insights")}
            aria-current={activeNav === "Insights" ? "page" : undefined}
          >
            <TrendingUp size={18} />
            <span>Insights</span>
          </button>
        </nav>

        <div className="side-label tools-label">PREFERENCES</div>

        <button
          className={`nav-item nav-settings ${activeNav === "Settings" ? "active" : ""}`}
          onClick={() => navigate("Settings")}
          aria-current={activeNav === "Settings" ? "page" : undefined}
        >
          <Settings2 size={18} />
          <span>Settings</span>
        </button>

        <div className="sidebar-spacer" />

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
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb"><strong>{activeNav}</strong></div>

          <div className="topbar-actions">
            <div className={`pulse-pill ${error ? "is-offline" : ""}`} title="127.0.0.1:8000">
              <svg className="pulse-svg" width="26" height="14" viewBox="0 0 26 14" aria-hidden="true">
                <polyline className="pulse-line" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" points="1,7 6,7 9,2 12,12 15,4 18,7 25,7" />
              </svg>
              <span>{error ? "OFFLINE" : "TRACKER ACTIVE"}</span>
            </div>

            <button
              type="button"
              className={`bulb-toggle ${light ? "is-light" : "is-dark"}`}
              onClick={toggleTheme}
              aria-label={`Switch to ${light ? "dark" : "light"} mode`}
              title={light ? "Switch to dark mode" : "Switch to light mode"}
            >
              <span className="bulb-cord" aria-hidden="true" />
              <span className="bulb-svg-wrap" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18h6" />
                  <path d="M10 22h4" />
                  <path d="M15.09 14c.18-.98.65-1.74 1.41-2.5A4.65 4.65 0 0 0 18 8 6 6 0 0 0 6 8c0 1 .23 2.23 1.5 3.5A4.61 4.61 0 0 1 8.91 14" fill={light ? "none" : "rgba(253, 224, 71, 0.35)"} />
                </svg>
              </span>
            </button>

            <button
              className={`icon-button windup-refresh ${refreshing ? "spinning" : ""}`}
              aria-label="Refresh statistics"
              title="Refresh statistics"
              onClick={() => void loadData(true)}
              disabled={refreshing}
            >
              <RefreshCw size={16} />
            </button>

            <button
              className="settings-button fader-btn"
              onClick={() => navigate("Settings")}
            >
              <svg className="fader-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <line x1="4" y1="8" x2="20" y2="8" />
                <circle className="fader-knob-1" cx="9" cy="8" r="2.5" fill="currentColor" />
                <line x1="4" y1="16" x2="20" y2="16" />
                <circle className="fader-knob-2" cx="15" cy="16" r="2.5" fill="currentColor" />
              </svg>
              Settings
            </button>
          </div>
        </header>

        <div className="page-content">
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

          {activeNav === "Overview" && (
            <>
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
              </section>
              <section className="kpi-strip" aria-label="Today's statistics">
                <button type="button" className="kpi-item" onClick={() => navigate("Insights")}>
                  <div className="kpi-head">
                    <span>TODAY</span>
                    <span className="kpi-arrow">↗</span>
                  </div>
                  <div className="kpi-val">{loading && !stats ? "—" : formatDuration(totalSeconds)}</div>
                  <div className="kpi-spark" aria-hidden="true">
                    {chartData.map((d) => {
                      const maxH = Math.max(0.5, ...chartData.map((x) => x.hours));
                      const pct = Math.max(12, Math.round((d.hours / maxH) * 100));
                      return <span key={d.date} className="kpi-spark-bar" style={{ height: `${pct}%` }} />;
                    })}
                  </div>
                  <div className="kpi-sub">Avg {formatDuration(averageDaily)}/day</div>
                </button>

                <button type="button" className="kpi-item" onClick={() => navigate("Applications")}>
                  <div className="kpi-head">
                    <span>MONITORED</span>
                    <span className="kpi-arrow">↗</span>
                  </div>
                  <div className="kpi-val">{loading && !stats ? "—" : applications.length}</div>
                  <div className="kpi-dots" aria-hidden="true">
                    {applications.slice(0, 6).map((a) => (
                      <span key={a.app_name} className={`kpi-app-dot cat-${getCategory(a.app_name).toLowerCase()}`} title={friendlyName(a.app_name)} />
                    ))}
                  </div>
                  <div className="kpi-sub">Active apps today</div>
                </button>

                <div
                  className="kpi-item kpi-interactive"
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate("Settings")}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") navigate("Settings"); }}
                >
                  <div className="kpi-head">
                    <span>DAILY GOAL</span>
                    <div className="kpi-quick-step" onClick={(e) => e.stopPropagation()}>
                      <button type="button" aria-label="Decrease goal 15m" onClick={() => changeGoal(Math.max(15, limitMinutes - 15))}>−</button>
                      <button type="button" aria-label="Increase goal 15m" onClick={() => changeGoal(Math.min(1440, limitMinutes + 15))}>+</button>
                    </div>
                  </div>
                  <div className="kpi-val">{Math.round(limitPercent)}%</div>
                  <div className="kpi-bar">
                    <div className="kpi-bar-fill" style={{ width: `${Math.min(100, limitPercent)}%` }} />
                  </div>
                  <div className="kpi-sub">
                    {totalSeconds >= limitSeconds
                      ? "Goal reached"
                      : `${formatDuration(limitSeconds - totalSeconds)} left of ${formatDuration(limitSeconds)}`}
                  </div>
                </div>

                <button type="button" className="kpi-item" onClick={() => navigate("Applications")}>
                  <div className="kpi-head">
                    <span>TOP APP</span>
                    <span className="kpi-arrow">↗</span>
                  </div>
                  <div className="kpi-val">{topApp ? friendlyName(topApp.app_name) : "—"}</div>
                  <div className="kpi-sub">
                    {topApp
                      ? `${formatDuration(topApp.seconds)} · ${totalSeconds > 0 ? Math.round((topApp.seconds / totalSeconds) * 100) : 0}% share`
                      : "No usage yet"}
                  </div>
                </button>
              </section>

              <section className="content-grid">
                {renderChart()}
                {renderGoal()}
              </section>

              {renderApplications(false)}
            </>
          )}

          {activeNav === "Applications" && (
            <section className="page-section">
              <section className="welcome-row">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-mark">✳</span>
                    YOUR SOFTWARE
                  </div>
                  <h1>
                    Your <span>applications.</span>
                  </h1>
                  <p className="welcome-subtitle">
                    See which applications take up your time today.
                  </p>
                </div>
              </section>

              <section className="stats-grid">
                <article className="stat-card featured-stat">
                  <div className="stat-top">
                    <div className="stat-icon"><Clock3 size={19} /></div>
                    <span className="stat-tag">TODAY</span>
                  </div>
                  <div className="stat-label">Total screen time</div>
                  <div className="stat-value">{formatDuration(totalSeconds)}</div>
                </article>

                <article className="stat-card">
                  <div className="stat-top">
                    <div className="stat-icon"><AppWindow size={19} /></div>
                    <span className="stat-neutral">TRACKED</span>
                  </div>
                  <div className="stat-label">Applications used</div>
                  <div className="stat-value">{applications.length}</div>
                </article>
              </section>

              {renderApplications(true)}
            </section>
          )}

          {activeNav === "Insights" && (
            <section className="page-section">
              <section className="welcome-row">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-mark">✳</span>
                    YOUR USAGE PATTERNS
                  </div>
                  <h1>
                    Small habits, <span>big picture.</span>
                  </h1>
                  <p className="welcome-subtitle">
                    A weekly summary based on your recorded screen time.
                  </p>
                </div>
              </section>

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

              <section className="stats-grid">
                <article className="stat-card featured-stat">
                  <div className="stat-top">
                    <div className="stat-icon"><Clock3 size={19} /></div>
                    <span className="stat-tag">7 DAYS</span>
                  </div>
                  <div className="stat-label">Weekly screen time</div>
                  <div className="stat-value">{formatDuration(weeklyTotal)}</div>
                  <div className="stat-foot">Total recorded this week</div>
                </article>

                <article className="stat-card">
                  <div className="stat-top">
                    <div className="stat-icon"><Activity size={19} /></div>
                    <span className="stat-neutral">AVERAGE</span>
                  </div>
                  <div className="stat-label">Daily average</div>
                  <div className="stat-value">{formatDuration(averageDaily)}</div>
                  <div className="stat-foot">Weekly total divided by seven days</div>
                </article>

                <article className="stat-card">
                  <div className="stat-top">
                    <div className="stat-icon"><Target size={19} /></div>
                    <span className="stat-neutral">TODAY</span>
                  </div>
                  <div className="stat-label">Daily goal used</div>
                  <div className="stat-value">
                    {Math.round(limitPercent)}<span className="value-unit">%</span>
                  </div>
                  <div className="stat-foot">
                    {formatDuration(Math.max(0, limitSeconds - totalSeconds))} remaining
                  </div>
                </article>

                <article className="stat-card">
                  <div className="stat-top">
                    <div className="stat-icon"><AppWindow size={19} /></div>
                    <span className="stat-neutral">TOP APP</span>
                  </div>
                  <div className="stat-label">Most-used application today</div>
                  <div className="stat-value top-app-value">
                    {topApp ? friendlyName(topApp.app_name) : "—"}
                  </div>
                  <div className="stat-foot">
                    {topApp ? formatDuration(topApp.seconds) : "No usage recorded yet"}
                  </div>
                </article>
              </section>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">30-DAY CONSISTENCY</div>
                    <h2>{goalStreak} day goal streak</h2>
                    <p>Days under your {formatDuration(limitSeconds)} daily limit over the last 30 days.</p>
                  </div>
                </div>
                <div className="heatmap-grid" role="list" aria-label="30 day screen time heatmap">
                  {heatmapDays.map((d) => (
                    <div
                      key={d.date}
                      role="listitem"
                      className={`heatmap-cell lvl-${d.level}`}
                      title={`${d.date} · ${formatDuration(d.seconds)}`}
                    />
                  ))}
                </div>
              </section>

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">FOCUS &amp; CATEGORIES</div>
                    <h2>Focus score: {focusPercent}%</h2>
                    <p>Tag apps below to separate deep work from browsing and entertainment.</p>
                  </div>
                </div>

                <div className="category-grid">
                  {categoryTotals.map((item) => (
                    <div key={item.category} className="category-stat">
                      <div className="category-stat-top">
                        <strong>{item.category}</strong>
                        <span>{formatDuration(item.seconds)} ({item.percent}%)</span>
                      </div>
                      <div className="category-bar">
                        <div className={`category-fill cat-${item.category.toLowerCase()}`} style={{ width: `${item.percent}%` }} />
                      </div>
                    </div>
                  ))}
                </div>

                {appsList.length > 0 && (
                  <div className="app-category-list">
                    {appsList.slice(0, 8).map((app) => (
                      <div key={app.app_name} className="app-category-row">
                        <span>{friendlyName(app.app_name)} · {formatDuration(app.seconds)}</span>
                        <select
                          aria-label={`Category for ${app.app_name}`}
                          value={getCategory(app.app_name)}
                          onChange={(e) => setAppCategory(app.app_name, e.target.value as AppCategory)}
                        >
                          {CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {renderChart()}
              {renderApplications(false)}
            </section>
          )}

          {activeNav === "Settings" && (
            <section className="page-section">
              <section className="welcome-row">
                <div>
                  <div className="eyebrow">
                    <span className="eyebrow-mark">✳</span>
                    MAKE IT YOURS
                  </div>
                  <h1>
                    Your <span>settings.</span>
                  </h1>
                  <p className="welcome-subtitle">
                    Customize your dashboard and daily screen-time goal.
                  </p>
                </div>
              </section>

              <section className="panel settings-page-panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">DAILY ROUTINE</div>
                    <h2>Screen-time goal</h2>
                    <p>Set a daily limit that works for you.</p>
                  </div>
                  <div className="panel-heading-icon">
                    <Target size={19} />
                  </div>
                </div>

                <div className="settings-option">
                  <div>
                    <strong>Daily screen-time limit</strong>
                    <p>Your dashboard progress updates when you change this value.</p>
                  </div>
                                    <div className="goal-stepper">
                    <button
                      type="button"
                      className="step-btn"
                      aria-label="Decrease daily limit by 15 minutes"
                      onClick={() => changeGoal(Math.max(15, limitMinutes - 15))}
                    >
                      −
                    </button>
                    <div className="goal-input-group">
                      <input
                        type="number"
                        min={0}
                        max={24}
                        aria-label="Daily goal hours"
                        value={Math.floor(limitMinutes / 60)}
                        onChange={(e) => {
                          const h = Math.max(0, Math.min(24, Number(e.target.value) || 0));
                          const m = limitMinutes % 60;
                          changeGoal(Math.max(15, h * 60 + m));
                        }}
                      />
                      <span>h</span>
                      <input
                        type="number"
                        min={0}
                        max={59}
                        step={5}
                        aria-label="Daily goal minutes"
                        value={limitMinutes % 60}
                        onChange={(e) => {
                          const h = Math.floor(limitMinutes / 60);
                          const m = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                          changeGoal(Math.max(15, h * 60 + m));
                        }}
                      />
                      <span>m</span>
                    </div>
                    <button
                      type="button"
                      className="step-btn"
                      aria-label="Increase daily limit by 15 minutes"
                      onClick={() => changeGoal(Math.min(1440, limitMinutes + 15))}
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="settings-option">
                  <div>
                    <strong>Today's progress</strong>
                    <p>
                      {formatDuration(totalSeconds)} used out of{" "}
                      {formatDuration(limitSeconds)}.
                    </p>
                  </div>
                  <strong>{Math.round(limitPercent)}%</strong>
                </div>
              </section>

              <section className="panel settings-page-panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">STARTUP &amp; SYSTEM</div>
                    <h2>Background launch</h2>
                    <p>Start the Screen Time Tracker tray app automatically when you sign in.</p>
                  </div>
                </div>

                <div className="settings-option">
                  <div>
                    <strong>Start automatically at login</strong>
                    <p>
                      {autoLaunchSupported
                        ? "Runs quietly in your system tray without opening a browser."
                        : "Available in the packaged desktop app (.exe / .dmg)."}
                    </p>
                  </div>
                                                      <button
                    type="button"
                    className={`startup-action-btn ${autoLaunch ? "is-on" : ""}`}
                    disabled={!autoLaunchSupported}
                    onClick={() => void toggleAutoLaunch()}
                  >
                    {autoLaunch ? "Disable auto-start" : "Enable auto-start"}
                  </button>
                </div>
              </section>

              <section className="panel settings-page-panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">APPEARANCE</div>
                    <h2>Make yourself comfortable</h2>
                    <p>Choose the look you prefer for your dashboard.</p>
                  </div>
                  <div className="panel-heading-icon">
                    {light ? <Sun size={19} /> : <Moon size={19} />}
                  </div>
                </div>

                <div className="settings-option">
                  <div>
                    <strong>{light ? "Light mode" : "Dark mode"}</strong>
                    <p>
                      {light
                        ? "Cream background with crisp black text."
                        : "A darker background for a quieter look."}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="settings-button"
                    onClick={toggleTheme}
                  >
                    {light ? <Moon size={16} /> : <Sun size={16} />}
                    Switch to {light ? "dark" : "light"}
                  </button>
                </div>
              </section>

              <section className="panel settings-page-panel">
                <div className="panel-header">
                  <div>
                    <div className="panel-kicker">TRACKER STATUS</div>
                    <h2>Your local activity</h2>
                    <p>Data is requested from the Python backend on your PC.</p>
                  </div>
                  <div className="panel-heading-icon">
                    <ShieldCheck size={19} />
                  </div>
                </div>

                <div className="settings-option">
                  <div>
                    <strong>Backend connection</strong>
                    <p>
                      {error
                        ? "The dashboard cannot currently reach the backend."
                        : lastUpdated
                          ? `Last successful update: ${lastUpdated.toLocaleTimeString()}`
                          : "Waiting for the first successful update."}
                    </p>
                  </div>
                  <button
                    className="settings-button"
                    onClick={() => void loadData(true)}
                    disabled={refreshing}
                  >
                    <RefreshCw size={16} />
                    {refreshing ? "Refreshing..." : "Test connection"}
                  </button>
                </div>
              </section>
            </section>
          )}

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
