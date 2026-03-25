"use client";

import { useEffect, useRef, useState, useTransition } from "react";

type RefreshApiPayload = {
  refreshState?: {
    status?: "idle" | "queued" | "in_progress" | "completed" | "failed";
    message?: string;
  };
};

const POLL_INTERVAL_MS = 4000;

export function RefreshButton() {
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [isPolling, setIsPolling] = useState(false);
  const intervalRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsPolling(false);
  };

  const resumeExistingRefresh = async () => {
    try {
      // Resume an already-running background job after a reload so the button
      // stays in sync with the server-side refresh state.
      const response = await fetch("/api/brief?refreshState=1", {
        method: "GET",
        cache: "no-store"
      });
      const payload = (await response.json().catch(() => null)) as RefreshApiPayload | null;

      if (!response.ok) {
        return;
      }

      const status = payload?.refreshState?.status;

      if (status === "queued" || status === "in_progress") {
        setStatusText(payload?.refreshState?.message || "Refresh is running in the background...");
        setIsPolling(true);
      }
    } catch {
      // Ignore stale resume errors; explicit refresh clicks surface errors separately.
    }
  };

  const checkStatus = async () => {
    try {
      const response = await fetch("/api/brief?status=1", {
        method: "GET",
        cache: "no-store"
      });
      const payload = (await response.json().catch(() => null)) as RefreshApiPayload | null;

      if (!response.ok) {
        throw new Error("Status check failed");
      }

      const refreshState = payload?.refreshState;
      const status = refreshState?.status;

      if (status === "queued" || status === "in_progress") {
        setStatusText(refreshState?.message || "Refresh is running in the background...");
        setIsPolling(true);
        return;
      }

      if (status === "completed") {
        setStatusText("Refresh completed. Reloading...");
        stopPolling();
        window.location.reload();
        return;
      }

      if (status === "failed") {
        setError(refreshState?.message || "Refresh failed");
        setStatusText(null);
        stopPolling();
        return;
      }

      setStatusText(null);
      stopPolling();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Status check failed");
      setStatusText(null);
      stopPolling();
    }
  };

  useEffect(() => {
    void resumeExistingRefresh();

    return () => {
      stopPolling();
    };
  }, []);

  useEffect(() => {
    if (!isPolling || intervalRef.current !== null) {
      return;
    }

    // Poll only while the server reports an active refresh job.
    intervalRef.current = window.setInterval(() => {
      void checkStatus();
    }, POLL_INTERVAL_MS);

    return () => {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isPolling]);

  const startRefresh = async () => {
      try {
        const response = await fetch("/api/brief?refresh=1", {
          method: "GET",
          cache: "no-store"
        });
        const payload = (await response.json().catch(() => null)) as RefreshApiPayload | null;

        if (!response.ok) {
          throw new Error("Refresh failed");
        }

        const status = payload?.refreshState?.status;
        const refreshMessage = payload?.refreshState?.message;

        if (status === "queued" || status === "in_progress") {
          setStatusText(refreshMessage || "Refresh started in the background...");
          setIsPolling(true);
          return;
        }

        if (status === "failed") {
          throw new Error(refreshMessage || "Refresh failed");
        }

        setStatusText("Refresh completed. Reloading...");
        window.location.reload();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Refresh failed");
      }
  };

  const handleClick = () => {
    setError(null);

    startTransition(() => {
      void startRefresh();
    });
  };

  return (
    <div className="refreshBox">
      <button className="refreshButton" onClick={handleClick} disabled={isPending || isPolling}>
        {isPending || isPolling ? "Refreshing..." : "Refresh now"}
      </button>
      {statusText ? <p className="statusText">{statusText}</p> : null}
      {error ? <p className="errorText">{error}</p> : null}
    </div>
  );
}
