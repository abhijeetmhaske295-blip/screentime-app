import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./App.css";

const API = "http://127.0.0.1:8000";
const CATEGORIES = ["Focus", "Browsing", "Entertainment", "Other"] as const;
type Category = (typeof CATEGORIES)[number];
type View = "today" | "timeline" | "settings";
type SortMode = "time" | "name" | "category";

const CAT_COLOR: Record<Category, string> = {
  Focus: "var(--cat-focus)",
  Browsing: "var(--cat-browsing)",
  Entertainment: "var(--cat-entertainment)",
  Other: "var(--cat-other)",
};

const BOOP_LINES = ["doing great!", "sip some water", "blink break", "cozy focus", "you got this"];

interface AppUsage { name: string; seconds: number; }
interface DailyEntry { date: string; seconds: number; topApp?: string; };

declare global {
  interface Window {
    electronAPI?: {
      getAutoLaunch?: () => Promise<boolean>;
      setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
    };
  }
}

const clampGoal = (min: number) => Math.max(15, Math.min(1440, Math.round(min)));

function fmtDur(seconds: number): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h 00m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

function guessCategory(name: string): Category {
  const n = name.toLowerCase();
  if (/(code|terminal|powershell|cmd|wt|obsidian|notion|vim|pycharm|intellij|figma|word|excel)/.test(n)) return "Focus";
  if (/(brave|chrome|firefox|edge|safari|arc|opera)/.test(n)) return "Browsing";
  if (/(vlc|spotify|netflix|youtube|steam|epic|music|twitch)/.test(n)) return "Entertainment";
  return "Other";
}

function normalizeStats(raw: unknown): AppUsage[] {
  if (!raw) return [];
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.applications)
      ? obj.applications
      : Array.isArray(obj.apps)
        ? obj.apps
        : Array.isArray(obj.data)
          ? obj.data
          : null;
  if (list) {
    return list
      .map((item) => {
        const rec = item as Record<string, unknown>;
        const name = String(rec.app_name ?? rec.app ?? rec.name ?? "").trim();
        const seconds = Number(rec.total_seconds ?? rec.seconds ?? (Number(rec.minutes ?? 0) * 60));
        return { name, seconds: Number.isFinite(seconds) ? Math.max(0, seconds) : 0 };
      })
      .filter((a) => a.name && a.seconds > 0);
  }
  return [];
}

function normalizeDaily(raw: unknown): DailyEntry[] {
  if (!raw) return [];
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(obj.days)
      ? obj.days
      : Array.isArray(obj.daily)
        ? obj.daily
        : [];
  return list
    .map((item) => {
      const rec = item as Record<string, unknown>;
      const date = String(rec.usage_date ?? rec.date ?? rec.day ?? "").trim();
      const seconds = Number(rec.total_seconds ?? rec.seconds ?? (Number(rec.minutes ?? 0) * 60));
      const topApp = rec.top_app ? String(rec.top_app) : undefined;
      return { date, seconds: Number.isFinite(seconds) ? Math.max(0, seconds) : 0, topApp };
    })
    .filter((d) => d.date && d.seconds > 0);
}

function formatShortDate(dateStr: string): string {
  const dt = new Date(dateStr);
  return Number.isNaN(dt.getTime()) ? dateStr : dt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatWeekday(dateStr: string): string {
  const dt = new Date(dateStr);
  return Number.isNaN(dt.getTime()) ? dateStr.slice(0, 3) : dt.toLocaleDateString(undefined, { weekday: "short" });
}

function useSlidingPill(
  containerRef: React.RefObject<HTMLDivElement | null>,
  pillRef: React.RefObject<HTMLDivElement | null>,
  dep: string | number
) {
  useLayoutEffect(() => {
    const update = () => {
      const container = containerRef.current;
      const pill = pillRef.current;
      if (!container || !pill) return;
      const active = container.querySelector<HTMLElement>("[aria-current='page'], [aria-pressed='true']");
      if (!active) return;
      const cRect = container.getBoundingClientRect();
      const bRect = active.getBoundingClientRect();
      const padLeft = parseFloat(getComputedStyle(container).paddingLeft) || 0;
      pill.style.width = `${bRect.width}px`;
      pill.style.transform = `translateX(${bRect.left - cRect.left - padLeft}px)`;
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [containerRef, pillRef, dep]);
}

export default function App() {
  const [view, setView] = useState<View>("today");
  const [theme, setTheme] = useState<"dark" | "light">(() => (localStorage.getItem("st_theme") === "light" ? "light" : "dark"));
  const [goalMinutes, setGoalMinutes] = useState<number>(() => {
    const saved = Number(localStorage.getItem("st_goal_minutes"));
    return Number.isFinite(saved) && saved >= 15 ? clampGoal(saved) : 300;
  });
  const [catMap, setCatMap] = useState<Record<string, Category>>(() => {
    try { return JSON.parse(localStorage.getItem("st_categories") || "{}"); } catch { return {}; }
  });
  const [apps, setApps] = useState<AppUsage[]>([]);
  const [daily, setDaily] = useState<DailyEntry[]>([]);
  const [online, setOnline] = useState(false);
  const [autoStart, setAutoStart] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [themeFlip, setThemeFlip] = useState(false);
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState("");
  const [bubble, setBubble] = useState("");
  const [boop, setBoop] = useState(false);
  const [boopIdx, setBoopIdx] = useState(0);
  const [sparks, setSparks] = useState(0);
  const [eyeOffset, setEyeOffset] = useState({ dx: 0, dy: 0 });
  const [historyRange, setHistoryRange] = useState<7 | 30>(30);
  const [selectedDayIdx, setSelectedDayIdx] = useState(0);
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState<"All" | Category>("All");
  const [sortMode, setSortMode] = useState<SortMode>("time");

  const tabTrackRef = useRef<HTMLDivElement>(null);
  const tabPillRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<HTMLDivElement>(null);
  const rangePillRef = useRef<HTMLDivElement>(null);
  const themeSegRef = useRef<HTMLDivElement>(null);
  const themePillRef = useRef<HTMLDivElement>(null);
  const buddyRef = useRef<HTMLButtonElement>(null);
  const toastTimer = useRef<number | null>(null);
  const bubbleTimer = useRef<number | null>(null);

  useSlidingPill(tabTrackRef, tabPillRef, view);
  useSlidingPill(rangeRef, rangePillRef, `${view}-${historyRange}`);
  useSlidingPill(themeSegRef, themePillRef, `${view}-${theme}`);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 1900);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("st_theme", theme);
  }, [theme]);

  const fetchData = useCallback(async (withSpin = false) => {
    if (withSpin) {
      setSpinning(true);
      window.setTimeout(() => setSpinning(false), 560);
    }
    try {
      const [hRes, sRes, dRes] = await Promise.all([
        fetch(`${API}/health`),
        fetch(`${API}/stats`),
        fetch(`${API}/stats/daily?days=30`),
      ]);
      setOnline(hRes.ok);
      if (sRes.ok) setApps(normalizeStats(await sRes.json()).sort((a, b) => b.seconds - a.seconds));
      if (dRes.ok) {
        const norm = normalizeDaily(await dRes.json());
        setDaily(norm);
        if (norm.length > 0) setSelectedDayIdx((prev) => (prev >= norm.length || prev === 0 ? norm.length - 1 : prev));
      }
    } catch {
      setOnline(false);
    }
  }, []);

  useEffect(() => {
    fetchData(false);
    const id = window.setInterval(() => fetchData(false), 15000);
    fetch(`${API}/limits`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.daily_limit_minutes === "number") {
          const clamped = clampGoal(d.daily_limit_minutes);
          setGoalMinutes(clamped);
          localStorage.setItem("st_goal_minutes", String(clamped));
        }
      })
      .catch(() => {});
    window.electronAPI?.getAutoLaunch?.().then((v) => setAutoStart(Boolean(v))).catch(() => {});
    return () => window.clearInterval(id);
  }, [fetchData]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const el = buddyRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setEyeOffset({
        dx: Math.max(-2.1, Math.min(2.1, (e.clientX - (r.left + r.width / 2)) / 140)),
        dy: Math.max(-1.6, Math.min(1.6, (e.clientY - (r.top + r.height / 2)) / 140)),
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeFlip(true);
    window.setTimeout(() => setThemeFlip(false), 380);
    setTheme((t) => (t === "dark" ? "light" : "dark"));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? "";
      if (tag === "input" || tag === "textarea" || tag === "select" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "1") setView("today");
      else if (e.key === "2") setView("timeline");
      else if (e.key === "3") setView("settings");
      else if (e.key.toLowerCase() === "r") fetchData(true);
      else if (e.key.toLowerCase() === "t") toggleTheme();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fetchData, toggleTheme]);

  const updateGoal = (minutes: number) => {
    const clamped = clampGoal(minutes);
    setGoalMinutes(clamped);
    localStorage.setItem("st_goal_minutes", String(clamped));
    fetch(`${API}/limits`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ daily_limit_minutes: clamped }),
    }).catch(() => {});
  };

  const getCategory = useCallback((name: string): Category => catMap[name] ?? guessCategory(name), [catMap]);

  const setAppCategory = (name: string, cat: Category) => {
    setCatMap((prev) => {
      const next = { ...prev, [name]: cat };
      localStorage.setItem("st_categories", JSON.stringify(next));
      return next;
    });
    showToast(`${name} -> ${cat}`);
  };

  const cycleCategory = (name: string) => {
    const cur = getCategory(name);
    setAppCategory(name, CATEGORIES[(CATEGORIES.indexOf(cur) + 1) % CATEGORIES.length]);
  };

  const totalSeconds = useMemo(() => apps.reduce((s, a) => s + a.seconds, 0), [apps]);
  const goalSeconds = goalMinutes * 60;
  const ratio = goalSeconds > 0 ? totalSeconds / goalSeconds : 0;
  const clampedRatio = Math.min(1, ratio);
  const diffSeconds = goalSeconds - totalSeconds;
  const topApp = apps[0];

  const catTotals = useMemo(() => {
    const totals: Record<Category, number> = { Focus: 0, Browsing: 0, Entertainment: 0, Other: 0 };
    apps.forEach((a) => { totals[getCategory(a.name)] += a.seconds; });
    return totals;
  }, [apps, getCategory]);

  const focusPct = totalSeconds > 0 ? Math.round((catTotals.Focus / totalSeconds) * 100) : 0;

  const streak = useMemo(() => {
    let count = 0;
    for (let i = daily.length - 1; i >= 0; i--) {
      if (daily[i].seconds <= goalSeconds) count++;
      else break;
    }
    return count;
  }, [daily, goalSeconds]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = apps.filter((a) => {
      const cat = getCategory(a.name);
      return (catFilter === "All" || cat === catFilter) && (!q || a.name.toLowerCase().includes(q) || cat.toLowerCase().includes(q));
    });
    if (sortMode === "name") return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sortMode === "category") return [...list].sort((a, b) => getCategory(a.name).localeCompare(getCategory(b.name)) || b.seconds - a.seconds);
    return list;
  }, [apps, catFilter, search, sortMode, getCategory]);

  const copySummary = () => {
    const lines = [
      `Screen Time (${fmtDur(totalSeconds)} / Goal ${fmtDur(goalSeconds)})`,
      ...apps.map((a) => `- ${a.name}: ${fmtDur(a.seconds)} (${getCategory(a.name)})`),
    ];
    navigator.clipboard?.writeText(lines.join("\n")).then(() => {
      setCopied(true);
      showToast("Summary copied");
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => showToast("Could not copy"));
  };

  const handleBoop = () => {
    setBoop(false);
    setSparks((s) => s + 1);
    window.requestAnimationFrame(() => setBoop(true));
    window.setTimeout(() => setBoop(false), 540);
    setBubble(BOOP_LINES[boopIdx % BOOP_LINES.length]);
    setBoopIdx((i) => i + 1);
    if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
    bubbleTimer.current = window.setTimeout(() => setBubble(""), 1600);
  };

  const toggleAutoStart = async () => {
    const next = !autoStart;
    if (window.electronAPI?.setAutoLaunch) {
      try {
        const res = await window.electronAPI.setAutoLaunch(next);
        setAutoStart(Boolean(res));
        showToast(res ? "Auto-start enabled" : "Auto-start disabled");
        return;
      } catch {
        showToast("Could not update auto-start");
        return;
      }
    }
    setAutoStart(next);
    showToast(next ? "Auto-start enabled" : "Auto-start disabled");
  };

  const buddyStroke = ratio > 1 ? "var(--cat-entertainment)" : "var(--cat-focus)";
  const moodText = ratio > 1 ? "Rest eyes" : ratio >= 0.8 ? "Almost there" : ratio >= 0.45 ? "Cozy focus" : "Fresh start";
  const maxAppSec = Math.max(apps[0]?.seconds ?? 1, 1);
  const selectedDay = daily[selectedDayIdx] ?? daily[daily.length - 1];
  const displayedDays = historyRange === 7 ? daily.slice(-7) : daily.slice(-30);
  const dayOffset = daily.length - displayedDays.length;
  const maxDaySec = Math.max(...displayedDays.map((d) => d.seconds), goalSeconds, 3600);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 1.8M5 4l2.5 2M19 4l-2.5 2" />
            </svg>
          </div>
          <span className="brand-label">Screen Time</span>
        </div>
        <nav className="tab-track" ref={tabTrackRef} aria-label="Primary views">
          <div className="tab-indicator" ref={tabPillRef} aria-hidden="true" />
          <button className="tab-btn" type="button" aria-current={view === "today" ? "page" : undefined} onClick={() => setView("today")}><span>Today</span><span className="tab-key">1</span></button>
          <button className="tab-btn" type="button" aria-current={view === "timeline" ? "page" : undefined} onClick={() => setView("timeline")}><span>Timeline &amp; Apps</span><span className="tab-key">2</span></button>
          <button className="tab-btn" type="button" aria-current={view === "settings" ? "page" : undefined} onClick={() => setView("settings")}><span>Settings</span><span className="tab-key">3</span></button>
        </nav>
        <div className="top-actions">
          <span className={`status-pill ${online ? "" : "offline"}`}><span className="status-dot" /><span className="status-text">{online ? "Active" : "Offline"}</span></span>
          <button className={`icon-btn ${spinning ? "spinning" : ""}`} type="button" onClick={() => fetchData(true)} aria-label="Refresh data" title="Refresh (R)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" /></svg>
          </button>
          <button className="icon-btn" type="button" onClick={toggleTheme} aria-label="Toggle theme" title="Toggle theme (T)">
            <span className={`theme-icon-wrap ${themeFlip ? "flip" : ""}`}>
              {theme === "dark" ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" /></svg>
              )}
            </span>
          </button>
        </div>
      </header>

      <div className="viewport">
        {view === "today" && (
          <section className="pane" aria-label="Today">
            <div className="today-hero-card">
              <div className="hero-row">
                <div className="hero-primary">
                  <div className="companion-wrap">
                    <div className={`speech-bubble ${bubble ? "show" : ""}`}>{bubble}</div>
                    {sparks > 0 && (
                      <div key={sparks} className="spark-burst" aria-hidden="true">
                        <svg width="10" height="10" viewBox="0 0 12 12" className="spark-p" style={{ "--tx": "-26px", "--ty": "-22px" } as React.CSSProperties}><path d="M6 10.5C2.5 8 1 6 1 4a2.5 2.5 0 0 1 5-1 2.5 2.5 0 0 1 5 1c0 2-1.5 4-5 6.5z" fill="var(--blush)" /></svg>
                        <svg width="10" height="10" viewBox="0 0 12 12" className="spark-p" style={{ "--tx": "22px", "--ty": "-24px" } as React.CSSProperties}><path d="M6 0l1.6 4.4L12 6l-4.4 1.6L6 12l-1.6-4.4L0 6l4.4-1.6z" fill="var(--cat-focus)" /></svg>
                      </div>
                    )}
                    <button ref={buddyRef} className={`companion-btn ${boop ? "boop" : ""}`} type="button" onClick={handleBoop} aria-label="Desk buddy">
                      <svg width="42" height="42" viewBox="0 0 42 42" fill="none">
                        <path d="M10.5 10.5L13 5.5l4 4.5" fill="var(--surface)" stroke={buddyStroke} strokeWidth="1.6" strokeLinejoin="round" />
                        <path d="M31.5 10.5L29 5.5l-4 4.5" fill="var(--surface)" stroke={buddyStroke} strokeWidth="1.6" strokeLinejoin="round" />
                        <rect x="6" y="9" width="30" height="27" rx="12" fill="var(--surface)" stroke={buddyStroke} strokeWidth="1.7" />
                        <ellipse className="companion-blush" cx="12" cy="25" rx="3" ry="1.8" fill="var(--blush)" opacity="0.38" />
                        <ellipse className="companion-blush" cx="30" cy="25" rx="3" ry="1.8" fill="var(--blush)" opacity="0.38" />
                        <g transform={`translate(${eyeOffset.dx.toFixed(2)}, ${eyeOffset.dy.toFixed(2)})`}>
                          {ratio > 1 ? (
                            <><path className="eye-blink" d="M12.5 20.5c1.4-1.6 3.6-1.6 5 0" stroke="var(--text)" strokeWidth="2" strokeLinecap="round" /><path className="eye-blink eye-blink-r" d="M24.5 20.5c1.4-1.6 3.6-1.6 5 0" stroke="var(--text)" strokeWidth="2" strokeLinecap="round" /></>
                          ) : (
                            <><g className="eye-blink"><circle cx="15" cy="20" r="2.3" fill="var(--text)" /><circle cx="15.8" cy="19.2" r="0.7" fill="var(--surface)" /></g><g className="eye-blink eye-blink-r"><circle cx="27" cy="20" r="2.3" fill="var(--text)" /><circle cx="27.8" cy="19.2" r="0.7" fill="var(--surface)" /></g></>
                          )}
                        </g>
                        {ratio > 1 ? (
                          <><ellipse cx="21" cy="27.6" rx="2.1" ry="1.4" stroke={buddyStroke} strokeWidth="1.6" /><text x="31" y="10" fill={buddyStroke} fontFamily="var(--font-mono)" fontSize="8" fontWeight="700" className="zzz">z</text></>
                        ) : (
                          <path d="M16.8 27.2c1.2 1.4 2.7 2.1 4.2 2.1s3-.7 4.2-2.1" stroke={buddyStroke} strokeWidth="2" strokeLinecap="round" />
                        )}
                      </svg>
                    </button>
                  </div>
                  <div>
                    <div className="hero-meta-top">
                      <span>{new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</span>
                      <span className="mood-tag">{moodText}</span>
                    </div>
                    <div className="hero-num">{fmtDur(totalSeconds)}</div>
                    <div className="hero-goal-inline">
                      <span className="mono">of {fmtDur(goalSeconds)} goal · {diffSeconds >= 0 ? `${fmtDur(diffSeconds)} remaining` : `${fmtDur(-diffSeconds)} over`}</span>
                      <span className="mini-step-group">
                        <button className="mini-step" type="button" onClick={() => updateGoal(goalMinutes - 15)}>−</button>
                        <button className="mini-step" type="button" onClick={() => updateGoal(goalMinutes + 15)}>+</button>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="hero-stats-group">
                  <div className="h-stat"><span className="h-stat-k">Focus share</span><span className="h-stat-v">{focusPct}%</span><span className="h-stat-s mono">{fmtDur(catTotals.Focus)}</span></div>
                  <div className="h-stat"><span className="h-stat-k">Top app</span><span className="h-stat-v" style={{ fontFamily: "var(--font-sans)", fontSize: "15px" }}>{topApp?.name ?? "—"}</span><span className="h-stat-s mono">{topApp ? fmtDur(topApp.seconds) : "0m"}</span></div>
                </div>
              </div>
              <div className="goal-bar-wrap">
                <div className="goal-bar-track">
                  <span className="goal-tick" style={{ left: "25%" }} /><span className="goal-tick" style={{ left: "50%" }} /><span className="goal-tick" style={{ left: "75%" }} />
                  <div className={`goal-bar-fill ${ratio > 1 ? "over" : ""}`} style={{ transform: `scaleX(${clampedRatio})` }} />
                </div>
                <div className={`goal-rider ${ratio > 1 ? "over" : ""}`} style={{ left: `${clampedRatio * 100}%` }} />
              </div>
            </div>

            <div className="today-grid">
              <section className="panel">
                <div className="panel-head">
                  <div><h2 className="panel-title">Category split</h2><span className="panel-meta">Today&apos;s balance across tracked apps</span></div>
                  <div className="legend">
                    {CATEGORIES.map((c) => <span key={c} className="leg-item"><span className={`dot ${c === "Entertainment" ? "dot-diamond" : ""}`} style={{ background: CAT_COLOR[c] }} />{c}</span>)}
                  </div>
                </div>
                <div className="stacked-bar">
                  {CATEGORIES.filter((c) => catTotals[c] > 0).map((c) => <div key={c} className="stacked-seg" style={{ flexGrow: catTotals[c], background: CAT_COLOR[c] }} />)}
                </div>
                <div className="split-grid">
                  {CATEGORIES.map((c) => (
                    <div key={c} className="split-item">
                      <span className="leg-item" style={{ fontSize: "11.5px", color: "var(--text-muted)" }}><span className="dot" style={{ background: CAT_COLOR[c] }} />{c}</span>
                      <span className="mono" style={{ fontSize: "14.5px", fontWeight: 600 }}>{fmtDur(catTotals[c])}</span>
                      <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>{totalSeconds > 0 ? Math.round((catTotals[c] / totalSeconds) * 100) : 0}%</span>
                    </div>
                  ))}
                </div>
              </section>
              <section className="panel">
                <div className="panel-head">
                  <div><h2 className="panel-title">Apps today</h2><span className="panel-meta">Click a pill to reclassify</span></div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <button className={`btn ${copied ? "copied" : ""}`} type="button" onClick={copySummary}>{copied ? "Copied" : "Copy"}</button>
                    <button className="btn btn-ghost" type="button" onClick={() => setView("timeline")}>All</button>
                  </div>
                </div>
                <div className="app-list">
                  {apps.length === 0 ? (
                    <div className="empty-state">{online ? "No activity recorded yet today." : "Waiting for local Python tracker on port 8000."}</div>
                  ) : apps.slice(0, 7).map((a) => {
                    const cat = getCategory(a.name);
                    return (
                      <div key={a.name} className="app-row">
                        <div className="app-id"><span className="app-glyph">{a.name.slice(0, 1).toUpperCase()}</span><span className="app-name">{a.name}</span></div>
                        <button className="cat-pill" data-cat={cat} type="button" onClick={() => cycleCategory(a.name)}><span className="dot" style={{ background: CAT_COLOR[cat], width: 6, height: 6 }} />{cat}</button>
                        <div className="bar-track"><div className="bar-fill" style={{ background: CAT_COLOR[cat], transform: `scaleX(${Math.max(0.03, a.seconds / maxAppSec)})` }} /></div>
                        <span className="app-dur">{fmtDur(a.seconds)}</span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </section>
        )}

        {view === "timeline" && (
          <section className="pane" aria-label="Timeline and Applications">
            <section className="panel">
              <div className="panel-head">
                <div><h2 className="panel-title">Consistency</h2><span className="panel-meta mono">{streak}-day streak under goal</span></div>
                <div className="range-switch" ref={rangeRef}>
                  <div className="range-pill" ref={rangePillRef} />
                  <button className="range-btn" type="button" aria-pressed={historyRange === 30} onClick={() => setHistoryRange(30)}>30 days</button>
                  <button className="range-btn" type="button" aria-pressed={historyRange === 7} onClick={() => setHistoryRange(7)}>7 days</button>
                </div>
              </div>
              {displayedDays.length === 0 ? (
                <div className="empty-state">Daily history will appear once tracked days are recorded.</div>
              ) : historyRange === 30 ? (
                <div className="heatmap-grid">
                  {displayedDays.map((d, i) => {
                    const realIdx = dayOffset + i;
                    const r = goalSeconds > 0 ? d.seconds / goalSeconds : 0;
                    const lvl = r > 1 ? "over" : r > 0.85 ? "3" : r > 0.55 ? "2" : r > 0.1 ? "1" : "0";
                    return <button key={d.date} className="heat-cell" type="button" data-level={lvl} aria-pressed={realIdx === selectedDayIdx} onClick={() => setSelectedDayIdx(realIdx)}>{formatShortDate(d.date).split(" ").pop()}</button>;
                  })}
                </div>
              ) : (
                <div className="seven-grid">
                  {displayedDays.map((d, i) => {
                    const realIdx = dayOffset + i;
                    const h = Math.max(8, Math.round((d.seconds / maxDaySec) * 94));
                    return (
                      <button key={d.date} className="seven-col" type="button" aria-pressed={realIdx === selectedDayIdx} onClick={() => setSelectedDayIdx(realIdx)}>
                        <div className="seven-bar-wrap"><div className="seven-bar" style={{ height: h, background: d.seconds > goalSeconds ? "var(--cat-entertainment)" : "var(--cat-focus)" }} /></div>
                        <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-2)" }}>{formatWeekday(d.date)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {selectedDay && (
                <div className="inspector">
                  <div className="insp-left"><span className="insp-title">{formatShortDate(selectedDay.date)}</span><span className="insp-sub">{fmtDur(selectedDay.seconds)}</span></div>
                  <div className="insp-chips">
                    <span className="mini-chip">{selectedDay.seconds <= goalSeconds ? "Under goal" : `${fmtDur(selectedDay.seconds - goalSeconds)} over`}</span>
                    {selectedDay.topApp && <span className="mini-chip">Top: <strong>{selectedDay.topApp}</strong></span>}
                  </div>
                </div>
              )}
            </section>
            <section className="panel">
              <div className="toolbar">
                <input className="search-input" type="search" placeholder="Filter applications..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <div className="filter-chips">{(["All", ...CATEGORIES] as const).map((f) => <button key={f} className="chip" type="button" aria-pressed={catFilter === f} onClick={() => setCatFilter(f)}>{f}</button>)}</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <select className="select-ctrl" value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)}>
                    <option value="time">Most time</option><option value="name">Name A–Z</option><option value="category">Category</option>
                  </select>
                  <button className="btn" type="button" onClick={copySummary}>Copy summary</button>
                </div>
              </div>
              <div className="app-list">
                <div className="table-row table-head"><span>Application</span><span>Category</span><span className="col-share" style={{ textAlign: "right" }}>Share</span><span style={{ textAlign: "right" }}>Duration</span></div>
                {filteredApps.length === 0 ? <div className="empty-state">No applications match your filter.</div> : filteredApps.map((a) => (
                  <div key={a.name} className="table-row">
                    <div className="app-id"><span className="app-glyph">{a.name.slice(0, 1).toUpperCase()}</span><span className="app-name">{a.name}</span></div>
                    <select className="select-ctrl" value={getCategory(a.name)} onChange={(e) => setAppCategory(a.name, e.target.value as Category)}>{CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                    <span className="mono col-share" style={{ textAlign: "right", fontSize: "12px", color: "var(--text-muted)" }}>{totalSeconds > 0 ? Math.round((a.seconds / totalSeconds) * 100) : 0}%</span>
                    <span className="app-dur">{fmtDur(a.seconds)}</span>
                  </div>
                ))}
              </div>
            </section>
          </section>
        )}

        {view === "settings" && (
          <section className="pane" aria-label="Settings">
            <section className="panel" style={{ padding: "2px 20px" }}>
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">Daily goal</div>
                  <div className="setting-desc">Scrub or type any limit from 15 minutes to 24 hours. Saves to your local database.</div>
                  <div className="preset-row">{[180, 240, 300, 360, 480].map((p) => <button key={p} className="chip" type="button" aria-pressed={goalMinutes === p} onClick={() => updateGoal(p)}>{p / 60}h</button>)}</div>
                </div>
                <div className="goal-controls">
                  <div className="stepper">
                    <button className="step-btn" type="button" onClick={() => updateGoal(goalMinutes - 15)}>−</button>
                    <label className="num-field"><input className="num-input" type="number" min={0} max={24} value={Math.floor(goalMinutes / 60)} onChange={(e) => updateGoal((Number(e.target.value) || 0) * 60 + (goalMinutes % 60))} /><span>h</span></label>
                    <label className="num-field"><input className="num-input" type="number" min={0} max={59} value={goalMinutes % 60} onChange={(e) => updateGoal(Math.floor(goalMinutes / 60) * 60 + (Number(e.target.value) || 0))} /><span>m</span></label>
                    <button className="step-btn" type="button" onClick={() => updateGoal(goalMinutes + 15)}>+</button>
                  </div>
                  <input className="goal-slider" type="range" min={15} max={720} step={15} value={Math.min(720, goalMinutes)} onChange={(e) => updateGoal(Number(e.target.value))} />
                </div>
              </div>
              <div className="setting-row">
                <div className="setting-info"><div className="setting-title">Auto-start at login</div><div className="setting-desc">{autoStart ? "Enabled. Screen Time will launch automatically when you sign in." : "Disabled. Start Screen Time automatically when you sign in."}</div></div>
                <button className="btn" type="button" onClick={toggleAutoStart}>{autoStart ? "Disable auto-start" : "Enable auto-start"}</button>
              </div>
              <div className="setting-row">
                <div className="setting-info"><div className="setting-title">Appearance</div><div className="setting-desc">Warm ceramic dark mode by default, or switch to the soft linen light surface.</div></div>
                <div className="theme-seg" ref={themeSegRef}>
                  <div className="theme-pill" ref={themePillRef} />
                  <button className="theme-btn" type="button" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}>Dark</button>
                  <button className="theme-btn" type="button" aria-pressed={theme === "light"} onClick={() => setTheme("light")}>Light</button>
                </div>
              </div>
            </section>
            <section className="panel">
              <div className="panel-head"><h2 className="panel-title">Keyboard shortcuts</h2></div>
              <div className="shortcut-grid">
                <div className="shortcut-item"><span>Today</span><span className="kbd">1</span></div>
                <div className="shortcut-item"><span>Timeline &amp; Apps</span><span className="kbd">2</span></div>
                <div className="shortcut-item"><span>Settings</span><span className="kbd">3</span></div>
                <div className="shortcut-item"><span>Refresh</span><span className="kbd">R</span></div>
                <div className="shortcut-item"><span>Toggle theme</span><span className="kbd">T</span></div>
              </div>
            </section>
          </section>
        )}
      </div>
      <div className={`toast ${toast ? "visible" : ""}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}

