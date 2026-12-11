"use client";

import { useCallback, useEffect, useState } from "react";
import { getAdminToken, saveAdminToken } from "@/lib/client/api";

export function useAdminToken() {
  const [token, setTokenState] = useState("");

  useEffect(() => {
    setTokenState(getAdminToken());
    const onChange = () => setTokenState(getAdminToken());
    window.addEventListener("cloudpeek-admin-token", onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener("cloudpeek-admin-token", onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  const save = useCallback((value: string) => {
    saveAdminToken(value.trim());
    setTokenState(value.trim());
  }, []);

  return { token, save };
}
