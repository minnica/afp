"use client";

import { useEffect, useState } from "react";
import { toast } from "@/components/ui/sonner";
import { DAY_ORDER_CHANGED } from "@/lib/expenseDayOrder";
import { syncExpenseDays } from "@/lib/expenseDaySync";

export function useExpenseDaySync(userId?: string) {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer = 0;
    let busy = false;
    let again = false;
    const schedule = (event?: Event) => {
      if (event instanceof CustomEvent && event.detail === "remote") return;
      if (signal.aborted) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, 200);
    };
    async function sync() {
      if (signal.aborted || !userId) return;
      if (busy) { again = true; return; }
      if (!navigator.onLine) { setPending(true); return; }
      busy = true;
      try {
        const result = await syncExpenseDays(userId, signal);
        if (signal.aborted || !result) return;
        setPending(false);
        if (result.conflicts.length) toast.warning("La revisión cambió en otro dispositivo. Se recuperó la versión de tu cuenta.");
        if (result.again) again = true;
      } catch {
        if (!signal.aborted) setPending(true);
      } finally {
        busy = false;
        if (again) { again = false; schedule(); }
      }
    }
    const refresh = () => { if (document.visibilityState === "visible") schedule(); };
    schedule();
    const interval = window.setInterval(refresh, 30000);
    window.addEventListener(DAY_ORDER_CHANGED, schedule);
    window.addEventListener("online", schedule);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener(DAY_ORDER_CHANGED, schedule);
      window.removeEventListener("online", schedule);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [userId]);
  return pending;
}
