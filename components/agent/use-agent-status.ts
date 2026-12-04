"use client";

import { useEffect, useState } from "react";
import { fetchStatus, type AgentStatus } from "@/lib/agent/client";

/** Configuration serveur de l'équipe (IA, Gmail) ; null pendant le chargement. */
export function useAgentStatus() {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  useEffect(() => {
    let alive = true;
    fetchStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => alive && setStatus({ ai: false, mail: false, access_code_required: false }));
    return () => {
      alive = false;
    };
  }, []);
  return status;
}
