import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import axios from "axios";
import { API_BASE_URL } from "../config/api";
import {
  addAuthenticationChangeListener,
} from "./notificationAuth";
import { NotificationContext } from "./notificationState";

const POLL_INTERVAL_MS = 60 * 1000;

const readAuthSnapshot = () => {
  const token = localStorage.getItem("token");
  const user = (() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null");
    } catch {
      return null;
    }
  })();
  const identity =
    user?._id || user?.id || user?.email || (token ? `token:${token}` : null);
  return { token, identity: identity ? String(identity) : null };
};

const makeAuthConfig = (token, extra = {}) => ({
  ...extra,
  withCredentials: false,
  headers: {
    ...(extra.headers || {}),
    Authorization: `Bearer ${token}`,
  },
});

export function NotificationProvider({ children }) {
  const [auth, setAuth] = useState(readAuthSnapshot);
  const authRef = useRef(auth);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const authFailedRef = useRef(false);
  const syncTaskRef = useRef(null);
  const refreshTaskRef = useRef(null);

  const updateAuth = useCallback(() => {
    const nextAuth = readAuthSnapshot();
    const previousAuth = authRef.current;
    if (
      previousAuth.token !== nextAuth.token ||
      previousAuth.identity !== nextAuth.identity
    ) {
      authFailedRef.current = false;
    }
    if (
      previousAuth.identity !== nextAuth.identity ||
      !nextAuth.token
    ) {
      setNotifications([]);
      setUnreadCount(0);
      setError("");
      setLoading(false);
    }
    authRef.current = nextAuth;
    setAuth(nextAuth);
  }, []);

  const isCurrentSession = useCallback(
    (token, identity) =>
      authRef.current.token === token &&
      authRef.current.identity === identity,
    []
  );

  const handleRequestError = useCallback((requestError, token, identity) => {
    if (!isCurrentSession(token, identity)) return;
    if (requestError.response?.status === 401) {
      authFailedRef.current = true;
      setNotifications([]);
      setUnreadCount(0);
      setError("Your session has expired. Please sign in again.");
      return;
    }
    setError(
      requestError.response?.data?.message ||
        "Notifications could not be updated. Check your connection and retry."
    );
  }, [isCurrentSession]);

  const refreshNotifications = useCallback(async () => {
    const { token, identity } = authRef.current;
    if (!token || authFailedRef.current) return false;
    const existing = refreshTaskRef.current;
    if (existing?.token === token && existing?.identity === identity) {
      return existing.promise;
    }

    const promise = (async () => {
      try {
        const [listResponse, countResponse] = await Promise.all([
          axios.get(`${API_BASE_URL}/notifications`, {
            ...makeAuthConfig(token),
            params: { page: 1, limit: 8, activeOnly: true },
          }),
          axios.get(`${API_BASE_URL}/notifications/unread-count`, {
            ...makeAuthConfig(token),
          }),
        ]);
        if (isCurrentSession(token, identity)) {
          setNotifications(listResponse.data.notifications || []);
          setUnreadCount(countResponse.data.unreadCount || 0);
          setError("");
        }
        return true;
      } catch (requestError) {
        handleRequestError(requestError, token, identity);
        return false;
      }
    })();

    refreshTaskRef.current = { token, identity, promise };
    try {
      return await promise;
    } finally {
      if (refreshTaskRef.current?.promise === promise) {
        refreshTaskRef.current = null;
      }
    }
  }, [handleRequestError, isCurrentSession]);

  const syncNotifications = useCallback(async () => {
    const { token, identity } = authRef.current;
    if (!token || authFailedRef.current) return false;
    const existing = syncTaskRef.current;
    if (existing?.token === token && existing?.identity === identity) {
      return existing.promise;
    }

    setLoading(true);
    const promise = (async () => {
      try {
        await axios.post(
          `${API_BASE_URL}/notifications/sync`,
          {},
          makeAuthConfig(token)
        );
        if (isCurrentSession(token, identity)) {
          await refreshNotifications();
        }
        return true;
      } catch (requestError) {
        handleRequestError(requestError, token, identity);
        return false;
      } finally {
        if (isCurrentSession(token, identity)) setLoading(false);
      }
    })();

    syncTaskRef.current = { token, identity, promise };
    try {
      return await promise;
    } finally {
      if (syncTaskRef.current?.promise === promise) {
        syncTaskRef.current = null;
      }
    }
  }, [
    handleRequestError,
    isCurrentSession,
    refreshNotifications,
  ]);

  const markNotificationRead = useCallback(
    async (notificationId) => {
      const { token, identity } = authRef.current;
      if (!token) return null;
      try {
        const response = await axios.patch(
          `${API_BASE_URL}/notifications/${notificationId}/read`,
          {},
          makeAuthConfig(token)
        );
        if (isCurrentSession(token, identity)) await refreshNotifications();
        return response.data.notification;
      } catch (requestError) {
        handleRequestError(requestError, token, identity);
        throw requestError;
      }
    },
    [handleRequestError, isCurrentSession, refreshNotifications]
  );

  const markAllNotificationsRead = useCallback(async () => {
    const { token, identity } = authRef.current;
    if (!token) return false;
    try {
      await axios.patch(
        `${API_BASE_URL}/notifications/read-all`,
        {},
        makeAuthConfig(token)
      );
      if (isCurrentSession(token, identity)) await refreshNotifications();
      return true;
    } catch (requestError) {
      handleRequestError(requestError, token, identity);
      throw requestError;
    }
  }, [handleRequestError, isCurrentSession, refreshNotifications]);

  const deleteNotification = useCallback(
    async (notificationId) => {
      const { token, identity } = authRef.current;
      if (!token) return false;
      try {
        await axios.delete(
          `${API_BASE_URL}/notifications/${notificationId}`,
          makeAuthConfig(token)
        );
        if (isCurrentSession(token, identity)) await refreshNotifications();
        return true;
      } catch (requestError) {
        handleRequestError(requestError, token, identity);
        throw requestError;
      }
    },
    [handleRequestError, isCurrentSession, refreshNotifications]
  );

  const clearReadNotifications = useCallback(async () => {
    const { token, identity } = authRef.current;
    if (!token) return false;
    try {
      const response = await axios.delete(
        `${API_BASE_URL}/notifications/clear-read`,
        makeAuthConfig(token)
      );
      if (isCurrentSession(token, identity)) await refreshNotifications();
      return response.data.deletedCount || 0;
    } catch (requestError) {
      handleRequestError(requestError, token, identity);
      throw requestError;
    }
  }, [handleRequestError, isCurrentSession, refreshNotifications]);

  useEffect(
    () => addAuthenticationChangeListener(updateAuth),
    [updateAuth]
  );

  useEffect(() => {
    authFailedRef.current = false;
    if (!auth.token) return undefined;

    const synchronizeIfVisible = () => {
      const currentAuth = readAuthSnapshot();
      if (
        currentAuth.token !== auth.token ||
        currentAuth.identity !== auth.identity
      ) {
        updateAuth();
        return;
      }
      if (document.visibilityState === "visible") void syncNotifications();
    };
    synchronizeIfVisible();
    const intervalId = window.setInterval(
      synchronizeIfVisible,
      POLL_INTERVAL_MS
    );
    document.addEventListener("visibilitychange", synchronizeIfVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", synchronizeIfVisible);
    };
  }, [auth.identity, auth.token, syncNotifications, updateAuth]);

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      loading,
      error,
      refreshNotifications,
      syncNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      clearReadNotifications,
    }),
    [
      notifications,
      unreadCount,
      loading,
      error,
      refreshNotifications,
      syncNotifications,
      markNotificationRead,
      markAllNotificationsRead,
      deleteNotification,
      clearReadNotifications,
    ]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}
