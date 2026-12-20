"use client";
import { localLogoutRunning } from "@/lib/logout";

import { uiFetch as apiFetch } from "@/lib/uiClient";

import { useIsMobile } from "@/hooks/use-mobile";
import { useNoticeDismissals } from "@/hooks/use-notice-dismissals";
import { navItems } from "@/lib/navigation";
import { getNoticeMonth, partitionNotices } from "@/lib/noticeDismissals";
import { supabase } from "@/lib/supabase";
import type { UiResponse } from "@/lib/uiResponseSchemas";
import type { Dashboard } from "@/lib/uiTypes";
import { errorMessage } from "@/lib/uiTypes";
import { ensureUserSetup } from "@/lib/userSetup";
import { mexicoDayNumber, nextMexicoMidnight, todayInMexico } from '@/lib/financialDates';
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

const DashboardContext = createContext<ReturnType<typeof useDashboardState> | null>(null);
const appRoutes = new Set(navItems.map((item) => item.href));
type DashboardState = { dashboard: Dashboard | null; summary: UiResponse<"dashboard/summary"> | null; userId: string | null; isLoading: boolean; error: string };
type DashboardRequest = { userId: string; mode: string; controller: AbortController; promise: Promise<void> | null };
const initialState: DashboardState = { dashboard: null, summary: null, userId: null, isLoading: true, error: "" };

function useDashboardState() {
  const pathname = usePathname();
  const router = useRouter();
  const mobile = useIsMobile();
  const [state, setState] = useState(initialState);
  const [today, setToday] = useState(() => new Date());
  const financialDate = new Date(mexicoDayNumber(today));
  const currentPeriod = financialDate.getUTCFullYear() * 12 + financialDate.getUTCMonth();
  const [selectedPeriod, setSelectedPeriod] = useState<number | null>(null);
  const paymentPeriod = selectedPeriod ?? currentPeriod;
  const analysisYear = Math.floor(paymentPeriod / 12);
  const [usageHistoryPeriod, setUsageHistoryPeriod] = useState("");
  const requestRef = useRef<DashboardRequest | null>(null);
  const loadedRouteRef = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const generationRef = useRef(0);
  const fullYearRef = useRef<number | null>(null);
  const setPaymentPeriod = useCallback((period: number) => {
    if (Math.floor(period / 12) !== analysisYear) {
      // No mezclar el año nuevo con los ciclos vecinos de la respuesta anterior.
      generationRef.current += 1;
      requestRef.current?.controller.abort();
      setState(previous => ({ ...previous, dashboard: null, isLoading: true, error: "" }));
    }
    setSelectedPeriod(period === currentPeriod ? null : period);
  }, [analysisYear, currentPeriod]);
  const setAnalysisYear = useCallback((year: number) => {
    setPaymentPeriod(year * 12 + paymentPeriod % 12);
  }, [paymentPeriod, setPaymentPeriod]);
  const noticePreferences = useNoticeDismissals({
    userId: state.userId,
    month: getNoticeMonth(today),
    enabled: appRoutes.has(pathname) && (mobile || pathname === "/dashboard" || pathname === "/analisis"),
  });
  const notices = partitionNotices(state.summary?.importantNotices || [], noticePreferences.entries, noticePreferences.month);

  const refresh = useCallback(async (options: { force?: boolean; silent?: boolean } = {}) => {
    const mode = pathname === "/dashboard" || pathname === "/analisis" ? `full:${analysisYear}` : "summary";
    const generation = generationRef.current;
    try {
      const { data: { session }, error } = await supabase.auth.getSession();
      if (generation !== generationRef.current) return;
      if (error) throw error;
      if (!session) {
        setState(initialState);
        router.replace("/login");
        return;
      }
      const userId = session.user.id;
      if (!options.force && requestRef.current?.userId === userId && requestRef.current.mode === mode) return requestRef.current.promise;

      const request: DashboardRequest = { userId, mode, controller: new AbortController(), promise: null };
      requestRef.current?.controller.abort();
      requestRef.current = request;
      const sameUser = userIdRef.current === userId;
      userIdRef.current = userId;
      setState((previous) => ({
        userId,
        dashboard: sameUser && fullYearRef.current === analysisYear ? previous.dashboard : null,
        summary: sameUser ? previous.summary : null,
        isLoading: !sameUser || (mode !== "summary" && fullYearRef.current !== analysisYear) || !(mode !== "summary" ? previous.dashboard : previous.summary),
        error: "",
      }));

      request.promise = (async () => {
        try {
          const errorMode = options.silent || (pathname !== "/dashboard" && pathname !== "/analisis") ? "inline" : "dialog";
          await ensureUserSetup(session.user, { errorMode });
          if (request.controller.signal.aborted) return;
          const requestDate = new Date();
          const params = new URLSearchParams({ userId, clientDate: todayInMexico(requestDate) });
          if (mode !== "summary") params.set("year", String(analysisYear));
          if (mode === "summary") {
            const response = await apiFetch(`/api/dashboard/summary?${params}`, { signal: request.controller.signal, expectedUserId: userId, errorMode });
            const summary = await response.json();
            if (!response.ok) throw new Error(summary.error || "No se pudo cargar la información.");
            if (!request.controller.signal.aborted) {
              setState(previous => ({ ...previous, dashboard: sameUser ? previous.dashboard : null, summary, userId, isLoading: false, error: "" }));
              setToday(requestDate);
            }
          } else {
            const response = await apiFetch(`/api/dashboard?${params}`, { signal: request.controller.signal, expectedUserId: userId, errorMode });
            const dashboard = await response.json();
            if (!response.ok) throw new Error(dashboard.error || "No se pudo cargar la información.");
            if (!request.controller.signal.aborted) {
              fullYearRef.current = analysisYear;
              setState({ dashboard, summary: dashboard, userId, isLoading: false, error: "" });
              setToday(requestDate);
            }
          }
        } catch (err) {
          if (!request.controller.signal.aborted) {
            setState((previous) => ({ ...previous, isLoading: false, error: errorMessage(err) || "No se pudo cargar la información." }));
          }
        } finally {
          if (requestRef.current === request) requestRef.current = null;
        }
      })();
      return request.promise;
    } catch (err) {
      if (generation === generationRef.current) {
        setState((previous) => ({ ...previous, isLoading: false, error: errorMessage(err) || "No se pudo cargar la información." }));
      }
    }
  }, [router, pathname, analysisYear]);

  useEffect(() => {
    if (!appRoutes.has(pathname) || (!mobile && pathname !== "/dashboard" && pathname !== "/analisis")) return;
    const nextDay = nextMexicoMidnight();
    const timer = window.setTimeout(() => {
      setToday(new Date());
      refresh({ silent: true });
    }, nextDay.getTime() - Date.now() + 100);
    return () => window.clearTimeout(timer);
  }, [pathname, mobile, today, refresh]);

  useEffect(() => {
    if (!appRoutes.has(pathname) || (!mobile && pathname !== "/dashboard" && pathname !== "/analisis")) return;
    if (loadedRouteRef.current !== `${pathname}:${analysisYear}`) {
      generationRef.current += 1;
      requestRef.current?.controller.abort();
      requestRef.current = null;
      loadedRouteRef.current = `${pathname}:${analysisYear}`;
      refresh();
    }
    const onFocus = () => { if (document.visibilityState === "visible") refresh({ silent: true }); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [pathname, mobile, refresh, analysisYear]);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session && userIdRef.current && session.user.id !== userIdRef.current)) {
        generationRef.current += 1;
        requestRef.current?.controller.abort();
        requestRef.current = null;
        userIdRef.current = null;
        fullYearRef.current = null;
        loadedRouteRef.current = null;
        setState(initialState);
        setSelectedPeriod(null);
        setUsageHistoryPeriod("");
        if (event === "SIGNED_OUT" && !localLogoutRunning) router.replace("/login");
      }
    });
    return () => {
      subscription.unsubscribe();
      generationRef.current += 1;
      requestRef.current?.controller.abort();
      requestRef.current = null;
      loadedRouteRef.current = null;
    };
  }, [router]);

  const value = useMemo(() => ({
    ...state, refresh, retry: refresh, today, analysisYear, setAnalysisYear,
    currentPeriod, paymentPeriod, setPaymentPeriod,
    usageHistoryPeriod, setUsageHistoryPeriod,
    noticePreferences, visibleNotices: notices.visible, hiddenNotices: notices.hidden,
  }), [state, refresh, today, analysisYear, setAnalysisYear, currentPeriod, paymentPeriod, setPaymentPeriod,
    usageHistoryPeriod, noticePreferences, notices.visible, notices.hidden]);

  return value;
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const value = useDashboardState();
  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

export function useDashboard() {
  const context = useContext(DashboardContext);
  if (!context) throw new Error("useDashboard requiere DashboardProvider.");
  return context;
}
