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
const DISPLAY_HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 06..23
const PREFS_KEY = "screentime_ui_prefs_v2";

interface AppUsage { name: string; seconds: number; }
interface HourEntry { app_name: string; seconds: number; }
interface HourlySlot { hour: number; entries: HourEntry[]; }
interface DailyEntry { date: string; seconds: number; topApp?: string; }

interface SparkParticle {
  id: number;
  tx: string;
  ty: string;
  color: string;
  d: string;
}

declare global {
  interface Window {
    electronAPI?: {
      getAutoLaunch?: () => Promise<boolean>;
      setAutoLaunch?: (enabled: boolean) => Promise<boolean>;
    };
  }
}

const clampGoal = (min: number) => Math.max(15, Math.min(1440, Math.round(min)));
const pad2 = (n: number) => String(n).padStart(2, "0");

function displayName(raw: string): string {
  return raw.replace(/\.exe$/i, "");
}

function fmtDur(seconds: number): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h 00m`;
  return `${h}h ${pad2(m)}m`;
}

function fmtShortDate(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3) return iso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

function fmtDayLabel(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3) return iso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString("en-US", { weekday: "short" });
}

function fmtDayNum(iso: string): string {
  const parts = iso.split("-");
  return parts.length === 3 ? String(Number(parts[2])) : iso;
}

function guessCategory(name: string): Category {
  const n = name.toLowerCase();
  if (/(code|terminal|powershell|cmd|wt|obsidian|notion|vim|pycharm|intellij|figma|word|excel|claude)/.test(n)) return "Focus";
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
  if (!list) return [];
  return list
    .map((item) => {
      const rec = item as Record<string, unknown>;
      const name = String(rec.app_name ?? rec.app ?? rec.name ?? "").trim();
      const seconds = Number(rec.total_seconds ?? rec.seconds ?? (Number(rec.minutes ?? 0) * 60));
      return { name, seconds: Number.isFinite(seconds) ? Math.max(0, seconds) : 0 };
    })
    .filter((a) => a.name && a.seconds > 0);
}

function normalizeHourly(raw: unknown): HourlySlot[] {
  const byHour = new Map<number, HourEntry[]>();
  for (let h = 0; h < 24; h++) byHour.set(h, []);
  if (!raw) {
    return DISPLAY_HOURS.map((hour) => ({ hour, entries: [] }));
  }
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(raw) ? raw : Array.isArray(obj.hours) ? obj.hours : [];
  for (const item of list) {
    const rec = item as Record<string, unknown>;
    const hour = Number(rec.hour);
    if (!Number.isFinite(hour) || hour < 0 || hour > 23) continue;
    const entriesRaw = Array.isArray(rec.entries) ? rec.entries : [];
    const entries: HourEntry[] = entriesRaw
      .map((e) => {
        const er = e as Record<string, unknown>;
        return {
          app_name: String(er.app_name ?? er.app ?? er.name ?? "").trim(),
          seconds: Number(er.seconds ?? 0),
        };
      })
      .filter((e) => e.app_name && e.seconds > 0);
    byHour.set(hour, entries);
  }
  return DISPLAY_HOURS.map((hour) => ({ hour, entries: byHour.get(hour) ?? [] }));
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
    .filter((d) => d.date && d.seconds >= 0);
}

function movePill(container: HTMLElement | null, activeEl: HTMLElement | null, pill: HTMLElement | null) {
  if (!container || !activeEl || !pill) return;
  const cRect = container.getBoundingClientRect();
  const bRect = activeEl.getBoundingClientRect();
  const padL = parseFloat(getComputedStyle(container).paddingLeft) || 0;
  pill.style.width = `${bRect.width}px`;
  pill.style.transform = `translateX(${bRect.left - cRect.left - padL}px)`;
}

export default function App() {
  const [view, setView] = useState<View>("today");
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (saved?.theme === "light" || saved?.theme === "dark") return saved.theme;
    } catch { /* ignore */ }
    return "dark";
  });
  const [catMap, setCatMap] = useState<Record<string, Category>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
      if (saved?.categories && typeof saved.categories === "object") return saved.categories;
    } catch { /* ignore */ }
    return {};
  });

  const [apps, setApps] = useState<AppUsage[]>([]);
  const [hourly, setHourly] = useState<HourlySlot[]>(() => DISPLAY_HOURS.map((hour) => ({ hour, entries: [] })));
  const [daily, setDaily] = useState<DailyEntry[]>([]);
  const [goalMinutes, setGoalMinutes] = useState<number>(300);
  const [online, setOnline] = useState<boolean>(false);
  const [autoStart, setAutoStart] = useState<boolean>(false);
  const [hasAutoStartApi, setHasAutoStartApi] = useState<boolean>(false);

  const [selectedHour, setSelectedHour] = useState<number>(() => {
    const h = new Date().getHours();
    return Math.max(6, Math.min(23, h));
  });
  const [previewHour, setPreviewHour] = useState<number | null>(null);
  const [historyRange, setHistoryRange] = useState<30 | 7>(30);
  const [selectedDayDate, setSelectedDayDate] = useState<string>("");
  const [filterCat, setFilterCat] = useState<"All" | Category>("All");
  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("time");

  const [toast, setToast] = useState("");
  const [bubble, setBubble] = useState("");
  const [boopTick, setBoopTick] = useState(0);
  const [spinTick, setSpinTick] = useState(0);
  const [copiedToday, setCopiedToday] = useState(false);
  const [sparks, setSparks] = useState<SparkParticle[]>([]);
  const [popCatApp, setPopCatApp] = useState<string | null>(null);
  const [eyeOffset, setEyeOffset] = useState({ dx: 0, dy: 0 });
  const [goalDraftH, setGoalDraftH] = useState("5");
  const [goalDraftM, setGoalDraftM] = useState("0");

  const tabTrackRef = useRef<HTMLDivElement>(null);
  const tabPillRef = useRef<HTMLDivElement>(null);
  const rangeTrackRef = useRef<HTMLDivElement>(null);
  const rangePillRef = useRef<HTMLDivElement>(null);
  const themeTrackRef = useRef<HTMLDivElement>(null);
  const themePillRef = useRef<HTMLDivElement>(null);
  const companionBtnRef = useRef<HTMLButtonElement>(null);
  const boopIdxRef = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const bubbleTimer = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);
  const sparkIdRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 1900);
  }, []);

  const getCategory = useCallback((name: string): Category => catMap[name] ?? guessCategory(name), [catMap]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ theme, categories: catMap }));
    } catch { /* ignore */ }
  }, [theme, catMap]);

  useEffect(() => {
    setGoalDraftH(String(Math.floor(goalMinutes / 60)));
    setGoalDraftM(String(goalMinutes % 60));
  }, [goalMinutes]);

  const fetchAll = useCallback(async (manual = false) => {
    if (manual) setSpinTick((t) => t + 1);
    try {
      const [statsRes, hourlyRes, dailyRes, limitsRes] = await Promise.all([
        fetch(`${API}/stats`),
        fetch(`${API}/stats/hourly`),
        fetch(`${API}/stats/daily?days=30`),
        fetch(`${API}/limits`),
      ]);
      if (statsRes.ok) {
        const parsed = normalizeStats(await statsRes.json()).sort((a, b) => b.seconds - a.seconds);
        setApps(parsed);
        setOnline(true);
      } else {
        setOnline(false);
      }
      if (hourlyRes.ok) {
        setHourly(normalizeHourly(await hourlyRes.json()));
      }
      if (dailyRes.ok) {
        const dList = normalizeDaily(await dailyRes.json());
        setDaily(dList);
        setSelectedDayDate((prev) => prev || (dList.length ? dList[dList.length - 1].date : ""));
      }
      if (limitsRes.ok) {
        const lim = (await limitsRes.json()) as { daily_limit_minutes?: number };
        if (Number.isFinite(lim.daily_limit_minutes)) {
          setGoalMinutes(clampGoal(lim.daily_limit_minutes!));
        }
      }
      if (manual) showToast("Stats refreshed");
    } catch {
      setOnline(false);
      if (manual) showToast("Tracker offline");
    }
  }, [showToast]);

  useEffect(() => {
    fetchAll(false);
    const id = window.setInterval(() => fetchAll(false), 30000);
    return () => window.clearInterval(id);
  }, [fetchAll]);

  useEffect(() => {
    const api = window.electronAPI;
    if (api?.getAutoLaunch) {
      setHasAutoStartApi(true);
      api.getAutoLaunch().then((v) => setAutoStart(Boolean(v))).catch(() => {});
    }
  }, []);

  const syncPills = useCallback(() => {
    const activeTab = tabTrackRef.current?.querySelector<HTMLElement>('[aria-current="page"]') ?? null;
    movePill(tabTrackRef.current, activeTab, tabPillRef.current);
    if (view === "timeline") {
      const activeRange = rangeTrackRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? null;
      movePill(rangeTrackRef.current, activeRange, rangePillRef.current);
    }
    if (view === "settings") {
      const activeTheme = themeTrackRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? null;
      movePill(themeTrackRef.current, activeTheme, themePillRef.current);
    }
  }, [view]);

  useLayoutEffect(() => {
    const id = requestAnimationFrame(syncPills);
    return () => cancelAnimationFrame(id);
  }, [syncPills, historyRange, theme]);

  useEffect(() => {
    window.addEventListener("resize", syncPills);
    return () => window.removeEventListener("resize", syncPills);
  }, [syncPills]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (view !== "today" || !companionBtnRef.current) return;
      const r = companionBtnRef.current.getBoundingClientRect();
      const dx = Math.max(-2.1, Math.min(2.1, (e.clientX - (r.left + r.width / 2)) / 140));
      const dy = Math.max(-1.6, Math.min(1.6, (e.clientY - (r.top + r.height / 2)) / 140));
      setEyeOffset({ dx, dy });
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => document.removeEventListener("pointermove", onMove);
  }, [view]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase() ?? "";
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "1") setView("today");
      else if (e.key === "2") setView("timeline");
      else if (e.key === "3") setView("settings");
      else if (e.key.toLowerCase() === "r") fetchAll(true);
      else if (e.key.toLowerCase() === "t") setTheme((t) => (t === "dark" ? "light" : "dark"));
      else if (view === "today" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        const delta = e.key === "ArrowRight" ? 1 : -1;
        setSelectedHour((h) => Math.max(6, Math.min(23, h + delta)));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [fetchAll, view]);

  const totalSeconds = useMemo(() => apps.reduce((s, a) => s + a.seconds, 0), [apps]);
  const goalSeconds = goalMinutes * 60;
  const ratio = totalSeconds / Math.max(goalSeconds, 1);
  const clamped = Math.min(1, ratio);
  const diffSec = goalSeconds - totalSeconds;

  const catTotals = useMemo(() => {
    const m: Record<Category, number> = { Focus: 0, Browsing: 0, Entertainment: 0, Other: 0 };
    apps.forEach((a) => { m[getCategory(a.name)] += a.seconds; });
    return m;
  }, [apps, getCategory]);

  const focusPct = Math.round((catTotals.Focus / Math.max(totalSeconds, 1)) * 100);
  const topApp = apps[0] ?? null;
  const maxAppSec = Math.max(...apps.map((a) => a.seconds), 1);

  const moodText =
    ratio > 1 ? "Rest eyes" : ratio >= 0.8 ? "Almost there" : ratio >= 0.45 ? "Cozy focus" : "Fresh start";
  const buddyStroke = ratio > 1 ? "var(--cat-entertainment)" : "var(--cat-focus)";

  const saveGoal = useCallback(async (nextMin: number) => {
    const clampedMin = clampGoal(nextMin);
    setGoalMinutes(clampedMin);
    try {
      const res = await fetch(`${API}/limits`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daily_limit_minutes: clampedMin }),
      });
      if (!res.ok) showToast("Could not save goal");
    } catch {
      showToast("Tracker offline");
    }
  }, [showToast]);

  const cycleCategory = (appName: string) => {
    const cur = getCategory(appName);
    const next = CATEGORIES[(CATEGORIES.indexOf(cur) + 1) % CATEGORIES.length];
    setCatMap((prev) => ({ ...prev, [appName]: next }));
    setPopCatApp(appName);
    window.setTimeout(() => setPopCatApp((p) => (p === appName ? null : p)), 340);
    showToast(`${displayName(appName)} → ${next}`);
  };

  const handleBoop = () => {
    setBoopTick((t) => t + 1);
    const line = BOOP_LINES[boopIdxRef.current % BOOP_LINES.length];
    boopIdxRef.current += 1;
    setBubble(line);
    if (bubbleTimer.current) window.clearTimeout(bubbleTimer.current);
    bubbleTimer.current = window.setTimeout(() => setBubble(""), 1600);

    const newSparks: SparkParticle[] = [
      { id: ++sparkIdRef.current, tx: "-26px", ty: "-22px", color: "var(--blush)", d: "M6 10.5C2.5 8 1 6 1 4a2.5 2.5 0 0 1 5-1 2.5 2.5 0 0 1 5 1c0 2-1.5 4-5 6.5z" },
      { id: ++sparkIdRef.current, tx: "22px", ty: "-24px", color: "var(--cat-focus)", d: "M6 0l1.6 4.4L12 6l-4.4 1.6L6 12l-1.6-4.4L0 6l4.4-1.6z" },
      { id: ++sparkIdRef.current, tx: "0px", ty: "-34px", color: "var(--cat-entertainment)", d: "M6 1l1.5 3.5L11 6l-3.5 1.5L6 11l-1.5-3.5L1 6l3.5-1.5z" },
    ];
    setSparks((prev) => [...prev, ...newSparks]);
    const ids = new Set(newSparks.map((s) => s.id));
    window.setTimeout(() => setSparks((prev) => prev.filter((s) => !ids.has(s.id))), 700);
  };

  const copySummary = (fromToday: boolean) => {
    const lines = [
      `Screen Time (${fmtDur(totalSeconds)} / Goal ${fmtDur(goalSeconds)})`,
      ...apps.map((a) => `- ${displayName(a.name)}: ${fmtDur(a.seconds)} (${getCategory(a.name)})`),
    ].join("\n");
    navigator.clipboard?.writeText(lines).then(() => {
      showToast("Summary copied");
      if (fromToday) {
        setCopiedToday(true);
        if (copyTimer.current) window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopiedToday(false), 1500);
      }
    }).catch(() => showToast("Could not copy"));
  };

  const toggleAutoStart = async () => {
    const api = window.electronAPI;
    if (!api?.setAutoLaunch) {
      showToast("Available in desktop app");
      return;
    }
    try {
      const updated = await api.setAutoLaunch(!autoStart);
      setAutoStart(Boolean(updated));
      showToast(updated ? "Auto-start enabled" : "Auto-start disabled");
    } catch {
      showToast("Could not update auto-start");
    }
  };

  const visibleHourly = useMemo(() => hourly, [hourly]);
  const hasAnyHourly = useMemo(() => visibleHourly.some((s) => s.entries.length > 0), [visibleHourly]);
  const activeHourNum = previewHour ?? selectedHour;
  const activeSlot = visibleHourly.find((s) => s.hour === activeHourNum) ?? visibleHourly[0];
  const activeSlotTotal = activeSlot.entries.reduce((s, e) => s + e.seconds, 0);

  const visibleDays = useMemo(() => (historyRange === 7 ? daily.slice(-7) : daily.slice(-30)), [daily, historyRange]);
  const selectedDay = daily.find((d) => d.date === selectedDayDate) ?? daily[daily.length - 1] ?? null;

  const streak = useMemo(() => {
    let s = 0;
    for (let i = daily.length - 1; i >= 0; i--) {
      if (daily[i].seconds <= goalSeconds) s++;
      else break;
    }
    return s;
  }, [daily, goalSeconds]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = apps.filter((a) => {
      const c = getCategory(a.name);
      const okCat = filterCat === "All" || c === filterCat;
      const clean = displayName(a.name).toLowerCase();
      const okQ = !q || clean.includes(q) || a.name.toLowerCase().includes(q) || c.toLowerCase().includes(q);
      return okCat && okQ;
    });
    if (sortMode === "time") list.sort((a, b) => b.seconds - a.seconds);
    else if (sortMode === "name") list.sort((a, b) => displayName(a.name).localeCompare(displayName(b.name)));
    else list.sort((a, b) => getCategory(a.name).localeCompare(getCategory(b.name)) || b.seconds - a.seconds);
    return list;
  }, [apps, filterCat, search, sortMode, getCategory]);

  const todayLabel = new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const maxDaySec = Math.max(...visibleDays.map((d) => d.seconds), goalSeconds, 3600);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="8" />
              <path d="M12 8v4l2.5 1.8" />
              <path d="M5 4l2.5 2M19 4l-2.5 2" />
            </svg>
          </div>
          <span className="brand-label">Screen Time</span>
        </div>

        <nav className="tab-track" ref={tabTrackRef} aria-label="Primary views">
          <div className="tab-indicator" ref={tabPillRef} aria-hidden="true" />
          <button className="tab-btn" type="button" aria-current={view === "today" ? "page" : undefined} onClick={() => setView("today")}>
            <span>Today</span>
          </button>
          <button className="tab-btn" type="button" aria-current={view === "timeline" ? "page" : undefined} onClick={() => setView("timeline")}>
            <span>Timeline &amp; Apps</span>
          </button>
          <button className="tab-btn" type="button" aria-current={view === "settings" ? "page" : undefined} onClick={() => setView("settings")}>
            <span>Settings</span>
          </button>
        </nav>

        <div className="top-actions">
          <span className="status-pill" title={online ? "Background tracking active" : "Waiting for Python tracker"}>
            <span className="status-dot" style={{ background: online ? "var(--cat-focus)" : "var(--cat-entertainment)" }} aria-hidden="true" />
            <span className="status-text">{online ? "Active" : "Offline"}</span>
          </span>

          <button key={spinTick} className={`icon-btn${spinTick > 0 ? " spinning" : ""}`} type="button" aria-label="Refresh stats" title="Refresh (R)" onClick={() => fetchAll(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>

          <button className="icon-btn" type="button" aria-label="Toggle theme" title="Toggle theme (T)" onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>
            <span className="theme-icon-wrap">
              {theme === "dark" ? (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
                </svg>
              ) : (
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
                </svg>
              )}
            </span>
          </button>
        </div>
      </header>

      <div className="viewport">
        {/* PANE 1: TODAY */}
        <section className={`pane${view === "today" ? " active anim-enter" : ""}`} aria-label="Today">
          <div className="today-hero-card">
            <div className="hero-row">
              <div className="hero-primary">
                <div className="companion-wrap">
                  <div className={`speech-bubble${bubble ? " show" : ""}`} role="status" aria-live="polite">{bubble}</div>
                  <div className="spark-burst" aria-hidden="true">
                    {sparks.map((s) => (
                      <svg key={s.id} width="10" height="10" viewBox="0 0 12 12" className="spark-p" style={{ "--tx": s.tx, "--ty": s.ty } as React.CSSProperties}>
                        <path d={s.d} fill={s.color} />
                      </svg>
                    ))}
                  </div>
                  <button ref={companionBtnRef} key={boopTick} className={`companion-btn${boopTick > 0 ? " boop" : ""}`} type="button" aria-label="Desk buddy — click to say hi" title="Boop me" onClick={handleBoop}>
                    <svg width="42" height="42" viewBox="0 0 42 42" fill="none" aria-hidden="true">
                      <path d="M10.5 10.5L13 5.5l4 4.5" fill="var(--surface)" stroke={buddyStroke} strokeWidth="1.6" strokeLinejoin="round" />
                      <path d="M31.5 10.5L29 5.5l-4 4.5" fill="var(--surface)" stroke={buddyStroke} strokeWidth="1.6" strokeLinejoin="round" />
                      <rect x="6" y="9" width="30" height="27" rx="12" fill="var(--surface)" stroke={buddyStroke} strokeWidth="1.7" />
                      <ellipse className="companion-blush" cx="12" cy="25" rx="3" ry="1.8" fill="var(--blush)" opacity="0.38" />
                      <ellipse className="companion-blush" cx="30" cy="25" rx="3" ry="1.8" fill="var(--blush)" opacity="0.38" />
                      <g transform={`translate(${eyeOffset.dx.toFixed(2)}, ${eyeOffset.dy.toFixed(2)})`}>
                        {ratio > 1 ? (
                          <>
                            <path className="eye-blink" d="M12.5 20.5c1.4-1.6 3.6-1.6 5 0" stroke="var(--text)" strokeWidth="2" strokeLinecap="round" />
                            <path className="eye-blink eye-blink-r" d="M24.5 20.5c1.4-1.6 3.6-1.6 5 0" stroke="var(--text)" strokeWidth="2" strokeLinecap="round" />
                          </>
                        ) : (
                          <>
                            <g className="eye-blink">
                              <circle cx="15" cy="20" r="2.3" fill="var(--text)" />
                              <circle cx="15.8" cy="19.2" r="0.7" fill="var(--surface)" />
                            </g>
                            <g className="eye-blink eye-blink-r">
                              <circle cx="27" cy="20" r="2.3" fill="var(--text)" />
                              <circle cx="27.8" cy="19.2" r="0.7" fill="var(--surface)" />
                            </g>
                          </>
                        )}
                      </g>
                      {ratio > 1 ? (
                        <>
                          <ellipse cx="21" cy="27.6" rx="2.1" ry="1.4" stroke={buddyStroke} strokeWidth="1.6" />
                          <text x="31" y="10" fill={buddyStroke} fontFamily="var(--font-mono)" fontSize="8" fontWeight="700" className="zzz">z</text>
                        </>
                      ) : (
                        <>
                          <path d="M17.2 27.2c1.1 1.4 2.5 2 3.8 2s2.7-.6 3.8-2" stroke={buddyStroke} strokeWidth="2" strokeLinecap="round" />
                          {ratio >= 0.8 && <path d="M35 8l1 2.4 2.4 1-2.4 1-1 2.4-1-2.4-2.4-1 2.4-1z" fill={buddyStroke} opacity="0.85" />}
                        </>
                      )}
                    </svg>
                  </button>
                </div>

                <div>
                  <div className="hero-meta-top">
                    <span>{todayLabel}</span>
                    <span className="mood-tag">{moodText}</span>
                  </div>
                  <div className="hero-num">{fmtDur(totalSeconds)}</div>
                  <div className="hero-goal-inline">
                    <span className="mono">
                      {diffSec >= 0
                        ? `of ${fmtDur(goalSeconds)} goal · ${fmtDur(diffSec)} remaining`
                        : `of ${fmtDur(goalSeconds)} goal · ${fmtDur(-diffSec)} over`}
                    </span>
                    <span className="mini-step-group" role="group" aria-label="Adjust daily goal">
                      <button className="mini-step" type="button" aria-label="Decrease goal by 15 minutes" onClick={() => saveGoal(goalMinutes - 15)}>−</button>
                      <button className="mini-step" type="button" aria-label="Increase goal by 15 minutes" onClick={() => saveGoal(goalMinutes + 15)}>+</button>
                    </span>
                  </div>
                </div>
              </div>

              <div className="hero-stats-group">
                <div className="h-stat">
                  <span className="h-stat-k">Focus share</span>
                  <span className="h-stat-v">{focusPct}%</span>
                  <span className="h-stat-s mono">{fmtDur(catTotals.Focus)}</span>
                </div>
                <div className="h-stat">
                  <span className="h-stat-k">Top app</span>
                  <span className="h-stat-v" style={{ fontFamily: "var(--font-sans)", fontSize: 15 }}>
                    {topApp ? displayName(topApp.name) : "—"}
                  </span>
                  <span className="h-stat-s mono">{topApp ? fmtDur(topApp.seconds) : "0m"}</span>
                </div>
              </div>
            </div>

            <div className="goal-bar-wrap">
              <div className="goal-bar-track">
                <span className="goal-tick" style={{ left: "25%" }} aria-hidden="true" />
                <span className="goal-tick" style={{ left: "50%" }} aria-hidden="true" />
                <span className="goal-tick" style={{ left: "75%" }} aria-hidden="true" />
                <div className={`goal-bar-fill${ratio > 1 ? " over" : ""}`} style={{ transform: `scaleX(${clamped.toFixed(3)})` }} />
              </div>
              <div className={`goal-rider${ratio > 1 ? " over" : ""}`} style={{ left: `${(clamped * 100).toFixed(2)}%` }} aria-hidden="true" />
            </div>
          </div>

          <div className="today-grid">
            <section className="panel" aria-label="Active hours timeline">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Active hours</h2>
                  <span className="panel-meta">
                    {hasAnyHourly ? "Hover or use ← → to scrub · click to pin" : "Live hourly tracking starts as you use apps"}
                  </span>
                </div>
                <div className="legend" aria-label="Category legend">
                  <span className="leg-item"><span className="dot" style={{ background: "var(--cat-focus)" }} />Focus</span>
                  <span className="leg-item"><span className="dot" style={{ background: "var(--cat-browsing)" }} />Browsing</span>
                  <span className="leg-item"><span className="dot dot-diamond" style={{ background: "var(--cat-entertainment)" }} />Entertainment</span>
                  <span className="leg-item"><span className="dot" style={{ background: "var(--cat-other)" }} />Other</span>
                </div>
              </div>

              <div className="timeline-strip" role="group" aria-label="Hourly activity bars">
                {visibleHourly.map((slot) => {
                  const sumSec = slot.entries.reduce((s, e) => s + e.seconds, 0);
                  const grouped: Record<Category, number> = { Focus: 0, Browsing: 0, Entertainment: 0, Other: 0 };
                  slot.entries.forEach((e) => { grouped[getCategory(e.app_name)] += e.seconds; });
                  return (
                    <button
                      key={slot.hour}
                      className="hour-slot"
                      type="button"
                      aria-pressed={slot.hour === selectedHour}
                      aria-label={`${pad2(slot.hour)}:00 — ${Math.round(sumSec / 60)} minutes active`}
                      onMouseEnter={() => setPreviewHour(slot.hour)}
                      onMouseLeave={() => setPreviewHour(null)}
                      onClick={() => setSelectedHour(slot.hour)}
                    >
                      <div className="hour-bars">
                        {sumSec === 0 ? (
                          <div className="hour-empty" />
                        ) : (
                          CATEGORIES.filter((c) => grouped[c] > 0).map((c) => (
                            <div
                              key={c}
                              className="hour-seg"
                              style={{
                                height: `${Math.max(14, Math.round((grouped[c] / 3600) * 108))}px`,
                                background: CAT_COLOR[c],
                              }}
                              title={`${c}: ${fmtDur(grouped[c])}`}
                            />
                          ))
                        )}
                      </div>
                      <span className="hour-lbl">{pad2(slot.hour)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="inspector" aria-live="polite">
                <div className="insp-left">
                  <span className="insp-title">{`${pad2(activeSlot.hour)}:00–${pad2((activeSlot.hour + 1) % 24)}:00`}</span>
                  <span className="insp-sub">
                    {activeSlotTotal > 0 ? `${fmtDur(activeSlotTotal)} active` : "No recorded activity"}
                  </span>
                </div>
                <div className="insp-chips">
                  {activeSlotTotal === 0 ? (
                    <span style={{ fontSize: "11.5px", color: "var(--text-muted)" }}>Idle hour</span>
                  ) : (
                    [...activeSlot.entries]
                      .sort((a, b) => b.seconds - a.seconds)
                      .slice(0, 5)
                      .map((e) => (
                        <span key={e.app_name} className="mini-chip">
                          <span className="dot" style={{ background: CAT_COLOR[getCategory(e.app_name)] }} />
                          <span>{displayName(e.app_name)}</span>
                          <span className="mono" style={{ color: "var(--text)" }}>{fmtDur(e.seconds)}</span>
                        </span>
                      ))
                  )}
                </div>
              </div>
            </section>

            <section className="panel" aria-label="Apps used today">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Apps today</h2>
                  <span className="panel-meta">Click a pill to reclassify</span>
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <button className={`btn${copiedToday ? " copied" : ""}`} type="button" onClick={() => copySummary(true)}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {copiedToday ? (
                        <path d="M20 6 9 17l-5-5" />
                      ) : (
                        <>
                          <rect x="9" y="9" width="13" height="13" rx="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </>
                      )}
                    </svg>
                    <span>{copiedToday ? "Copied" : "Copy"}</span>
                  </button>
                  <button className="btn btn-ghost" type="button" onClick={() => setView("timeline")}>All</button>
                </div>
              </div>

              <div className="app-list">
                {apps.length === 0 ? (
                  <div className="empty-state">No app activity recorded yet today.</div>
                ) : (
                  apps.slice(0, 7).map((a) => {
                    const cat = getCategory(a.name);
                    const clean = displayName(a.name);
                    return (
                      <div className="app-row" key={a.name}>
                        <div className="app-id">
                          <span className="app-glyph" aria-hidden="true">{clean.slice(0, 1).toUpperCase()}</span>
                          <span className="app-name" title={a.name}>{clean}</span>
                        </div>
                        <button
                          className={`cat-pill${popCatApp === a.name ? " pop" : ""}`}
                          data-cat={cat}
                          type="button"
                          title="Click to change category"
                          onClick={() => cycleCategory(a.name)}
                        >
                          <span className="dot" style={{ width: 6, height: 6, background: CAT_COLOR[cat] }} />
                          <span className="cat-txt">{cat}</span>
                        </button>
                        <div className="bar-track" aria-hidden="true">
                          <div className="bar-fill" style={{ background: CAT_COLOR[cat], transform: `scaleX(${Math.max(0.03, a.seconds / maxAppSec).toFixed(3)})` }} />
                        </div>
                        <span className="app-dur">{fmtDur(a.seconds)}</span>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </section>

        {/* PANE 2: TIMELINE & APPS */}
        <section className={`pane${view === "timeline" ? " active anim-enter" : ""}`} aria-label="Timeline and Applications">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">Consistency</h2>
                <span className="panel-meta mono">{`${streak}-day streak under goal`}</span>
              </div>
              <div className="range-switch" ref={rangeTrackRef} role="group" aria-label="History range">
                <div className="range-pill" ref={rangePillRef} aria-hidden="true" />
                <button className="range-btn" type="button" aria-pressed={historyRange === 30} onClick={() => setHistoryRange(30)}>30 days</button>
                <button className="range-btn" type="button" aria-pressed={historyRange === 7} onClick={() => setHistoryRange(7)}>7 days</button>
              </div>
            </div>

            {visibleDays.length === 0 ? (
              <div className="empty-state">Daily history will appear once tracked days are recorded.</div>
            ) : historyRange === 30 ? (
              <div className="heatmap-grid" role="group" aria-label="30-day consistency grid">
                {visibleDays.map((d) => {
                  const r = d.seconds / Math.max(goalSeconds, 1);
                  const lvl = r > 1 ? "over" : r > 0.85 ? "3" : r > 0.55 ? "2" : r > 0.1 ? "1" : "0";
                  return (
                    <button
                      key={d.date}
                      className="heat-cell"
                      type="button"
                      data-level={lvl}
                      aria-pressed={selectedDay?.date === d.date}
                      title={`${fmtShortDate(d.date)}: ${fmtDur(d.seconds)}`}
                      onClick={() => setSelectedDayDate(d.date)}
                    >
                      {fmtDayNum(d.date)}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="seven-grid" role="group" aria-label="7-day bar breakdown">
                {visibleDays.map((d, idx) => {
                  const h = Math.max(8, Math.round((d.seconds / maxDaySec) * 94));
                  const isOver = d.seconds > goalSeconds;
                  const isToday = idx === visibleDays.length - 1;
                  const color = isOver ? "var(--cat-entertainment)" : isToday ? "var(--accent)" : "var(--cat-focus)";
                  return (
                    <button
                      key={d.date}
                      className="seven-col"
                      type="button"
                      aria-pressed={selectedDay?.date === d.date}
                      onClick={() => setSelectedDayDate(d.date)}
                    >
                      <div className="seven-bar-wrap">
                        <div className="seven-bar" style={{ height: `${h}px`, background: color, opacity: isToday ? 1 : 0.75 }} />
                      </div>
                      <span className="mono" style={{ fontSize: 10.5, color: "var(--text-2)" }}>{fmtDayLabel(d.date)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {selectedDay && (
              <div className="inspector" aria-live="polite">
                <div className="insp-left">
                  <span className="insp-title">{fmtShortDate(selectedDay.date)}</span>
                  <span className="insp-sub">{fmtDur(selectedDay.seconds)}</span>
                </div>
                <div className="insp-chips">
                  <span className="mini-chip">
                    {selectedDay.seconds <= goalSeconds ? "Under goal" : `${fmtDur(selectedDay.seconds - goalSeconds)} over`}
                  </span>
                  {selectedDay.topApp && (
                    <span className="mini-chip">
                      Top: <strong style={{ color: "var(--text)" }}>{displayName(selectedDay.topApp)}</strong>
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Category split</h2>
              <span className="panel-meta mono">{`${fmtDur(totalSeconds)} total`}</span>
            </div>
            <div className="stacked-bar" role="img" aria-label="Proportional category breakdown">
              {CATEGORIES.filter((c) => catTotals[c] > 0).map((c) => (
                <div key={c} className="stacked-seg" style={{ flexGrow: catTotals[c], background: CAT_COLOR[c] }} title={`${c}: ${fmtDur(catTotals[c])}`} />
              ))}
            </div>
            <div className="split-grid">
              {CATEGORIES.map((c) => {
                const pct = Math.round((catTotals[c] / Math.max(totalSeconds, 1)) * 100);
                return (
                  <div key={c} className="split-item">
                    <span className="leg-item" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                      <span className="dot" style={{ background: CAT_COLOR[c] }} />
                      {c}
                    </span>
                    <span className="mono" style={{ fontSize: 14.5, fontWeight: 600 }}>{fmtDur(catTotals[c])}</span>
                    <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>{pct}%</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel">
            <div className="toolbar">
              <div className="search-box">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" />
                </svg>
                <input className="search-input" type="search" placeholder="Filter applications..." value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Filter applications" />
              </div>

              <div className="filter-chips" role="group" aria-label="Category filter">
                {(["All", ...CATEGORIES] as const).map((f) => (
                  <button key={f} className="chip" type="button" aria-pressed={filterCat === f} onClick={() => setFilterCat(f)}>{f}</button>
                ))}
              </div>

              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select className="select-ctrl" value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)} aria-label="Sort applications">
                  <option value="time">Most time</option>
                  <option value="name">Name A–Z</option>
                  <option value="category">Category</option>
                </select>
                <button className="btn" type="button" onClick={() => copySummary(false)}>Copy summary</button>
              </div>
            </div>

            <div className="app-list">
              {filteredApps.length === 0 ? (
                <div className="empty-state">No applications match your filter.</div>
              ) : (
                <>
                  <div className="table-row table-head" aria-hidden="true">
                    <span>Application</span>
                    <span>Category</span>
                    <span className="col-share" style={{ textAlign: "right" }}>Share</span>
                    <span style={{ textAlign: "right" }}>Duration</span>
                  </div>
                  {filteredApps.map((a) => {
                    const cat = getCategory(a.name);
                    const clean = displayName(a.name);
                    const pct = Math.round((a.seconds / Math.max(totalSeconds, 1)) * 100);
                    return (
                      <div className="table-row" key={a.name}>
                        <div className="app-id">
                          <span className="app-glyph" aria-hidden="true">{clean.slice(0, 1).toUpperCase()}</span>
                          <span className="app-name" title={a.name}>{clean}</span>
                        </div>
                        <select
                          className="select-ctrl"
                          value={cat}
                          aria-label={`Category for ${clean}`}
                          onChange={(e) => {
                            const next = e.target.value as Category;
                            setCatMap((prev) => ({ ...prev, [a.name]: next }));
                            showToast(`${clean} → ${next}`);
                          }}
                        >
                          {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <span className="mono col-share" style={{ textAlign: "right", fontSize: 12, color: "var(--text-muted)" }}>{pct}%</span>
                        <span className="app-dur">{fmtDur(a.seconds)}</span>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </section>
        </section>

        {/* PANE 3: SETTINGS */}
        <section className={`pane${view === "settings" ? " active anim-enter" : ""}`} aria-label="Settings">
          <section className="panel" style={{ padding: "2px 20px" }}>
            <div className="setting-row">
              <div className="setting-info">
                <div className="setting-title">Daily goal</div>
                <div className="setting-desc">Scrub or type any limit from 15 minutes to 24 hours. Saved in SQLite and updates live.</div>
                <div className="preset-row" role="group" aria-label="Quick goal presets">
                  {[180, 240, 300, 360, 480].map((p) => (
                    <button key={p} className="chip" type="button" aria-pressed={goalMinutes === p} onClick={() => saveGoal(p)}>
                      {p / 60}h
                    </button>
                  ))}
                </div>
              </div>

              <div className="goal-controls">
                <div className="stepper" role="group" aria-label="Daily goal stepper">
                  <button className="step-btn" type="button" aria-label="Decrease goal by 15 minutes" onClick={() => saveGoal(goalMinutes - 15)}>−</button>
                  <label className="num-field">
                    <input
                      className="num-input"
                      type="number"
                      min={0}
                      max={24}
                      value={goalDraftH}
                      onChange={(e) => setGoalDraftH(e.target.value)}
                      onBlur={() => saveGoal((parseInt(goalDraftH, 10) || 0) * 60 + (parseInt(goalDraftM, 10) || 0))}
                      aria-label="Hours"
                    />
                    <span>h</span>
                  </label>
                  <label className="num-field">
                    <input
                      className="num-input"
                      type="number"
                      min={0}
                      max={59}
                      value={goalDraftM}
                      onChange={(e) => setGoalDraftM(e.target.value)}
                      onBlur={() => saveGoal((parseInt(goalDraftH, 10) || 0) * 60 + (parseInt(goalDraftM, 10) || 0))}
                      aria-label="Minutes"
                    />
                    <span>m</span>
                  </label>
                  <button className="step-btn" type="button" aria-label="Increase goal by 15 minutes" onClick={() => saveGoal(goalMinutes + 15)}>+</button>
                </div>
                <input
                  className="goal-slider"
                  type="range"
                  min={15}
                  max={720}
                  step={15}
                  value={Math.min(720, goalMinutes)}
                  onChange={(e) => saveGoal(Number(e.target.value))}
                  aria-label="Slide to adjust daily goal"
                />
              </div>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <div className="setting-title">Auto-start at login</div>
                <div className="setting-desc">
                  {hasAutoStartApi
                    ? autoStart
                      ? "Enabled. Screen Time will launch automatically when you sign in."
                      : "Disabled. Start Screen Time automatically when you sign in to your computer."
                    : "Available in the installed desktop app."}
                </div>
              </div>
              <button className="btn" type="button" onClick={toggleAutoStart}>
                {autoStart ? "Disable auto-start" : "Enable auto-start"}
              </button>
            </div>

            <div className="setting-row">
              <div className="setting-info">
                <div className="setting-title">Appearance</div>
                <div className="setting-desc">Warm ceramic dark mode by default, or switch to the soft linen light surface.</div>
              </div>
              <div className="theme-seg" ref={themeTrackRef} role="group" aria-label="Theme selection">
                <div className="theme-pill" ref={themePillRef} aria-hidden="true" />
                <button className="theme-btn" type="button" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")}>Dark</button>
                <button className="theme-btn" type="button" aria-pressed={theme === "light"} onClick={() => setTheme("light")}>Light</button>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="panel-title">Keyboard shortcuts</h2>
              <span className="panel-meta">{online ? "Connected to local tracker" : "Tracker offline"}</span>
            </div>
            <div className="shortcut-grid">
              <div className="shortcut-item"><span>Today</span><span className="kbd">1</span></div>
              <div className="shortcut-item"><span>Timeline &amp; Apps</span><span className="kbd">2</span></div>
              <div className="shortcut-item"><span>Settings</span><span className="kbd">3</span></div>
              <div className="shortcut-item"><span>Scrub hours</span><span className="kbd">← →</span></div>
              <div className="shortcut-item"><span>Refresh</span><span className="kbd">R</span></div>
              <div className="shortcut-item"><span>Toggle theme</span><span className="kbd">T</span></div>
            </div>
          </section>
        </section>
      </div>

      <div className={`toast${toast ? " visible" : ""}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}