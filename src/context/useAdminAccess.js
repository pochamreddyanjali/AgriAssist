import { useEffect, useState, useSyncExternalStore } from "react";
import axios from "axios";
import { API_BASE_URL } from "../config/api";
import { profileAccess } from "../utils/adminAccess";
import { addAuthenticationChangeListener, notifyAuthenticationChanged } from "./notificationAuth";

const session = () => localStorage.getItem("token");

export function useAdminAccess() {
  const token = useSyncExternalStore(addAuthenticationChangeListener, session);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && session() === token;
    const finish = status => { if (current()) setResult({token, attempt, status}); };
    axios.get(API_BASE_URL + "/auth/profile", {
      headers: { Authorization: "Bearer " + token }, signal: controller.signal,
      timeout: 15000, withCredentials: false,
    }).then(({data}) => finish(profileAccess(data))).catch(error => {
      if (!current()) return;
      if (error.response?.status === 401) {
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        notifyAuthenticationChanged();
      } else finish(error.response?.status === 403 ? "denied" : "error");
    });
    const refresh = () => setAttempt(n => n + 1);
    const deny = () => { finish("denied"); controller.abort(); };
    window.addEventListener("agriassist:admin-denied", deny);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); window.removeEventListener("agriassist:admin-denied", deny); };
  }, [token, attempt]);
  return { status: result?.token === token && (result.attempt === attempt || result.status === "allowed") ? result.status : "checking",
    retry: () => setAttempt(n => n + 1) };
}
