import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link, useNavigate } from "react-router-dom";
import NotificationBell from "../components/NotificationBell";
import { API_BASE_URL } from "../config/api";
import { useNotifications } from "../context/notificationState";
import "./Notifications.css";

const PAGE_SIZE = 12;
const NOTIFICATION_TYPES = [
  ["reminder_upcoming", "Upcoming reminder"],
  ["reminder_due", "Reminder due"],
  ["reminder_overdue", "Overdue reminder"],
  ["general", "General"],
];

const authConfig = () => {
  const token = localStorage.getItem("token");
  return {
    withCredentials: false,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  };
};

const getErrorMessage = (error) =>
  error.response?.data?.message || "Unable to load notifications. Please retry.";

const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

function Notifications() {
  const navigate = useNavigate();
  const {
    unreadCount,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearReadNotifications,
  } = useNotifications();
  const [notifications, setNotifications] = useState([]);
  const [readFilter, setReadFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionId, setActionId] = useState("");
  const [notice, setNotice] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);
  const requestId = useRef(0);

  const loadNotifications = useCallback(async () => {
    const currentRequestId = ++requestId.current;
    setLoading(true);
    setError("");
    const params = { page, limit: PAGE_SIZE };
    if (readFilter !== "all") params.isRead = readFilter;
    if (typeFilter) params.type = typeFilter;
    try {
      const response = await axios.get(`${API_BASE_URL}/notifications`, {
        ...authConfig(),
        params,
      });
      if (currentRequestId === requestId.current) {
        const nextPagination = response.data.pagination || null;
        if (
          nextPagination?.totalPages > 0 &&
          page > nextPagination.totalPages
        ) {
          setPage(nextPagination.totalPages);
          return;
        }
        setNotifications(response.data.notifications || []);
        setPagination(nextPagination);
      }
    } catch (requestError) {
      if (currentRequestId === requestId.current) {
        setNotifications([]);
        setPagination(null);
        setError(getErrorMessage(requestError));
      }
    } finally {
      if (currentRequestId === requestId.current) setLoading(false);
    }
  }, [page, readFilter, typeFilter]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadNotifications();
    });
    return () => {
      active = false;
      requestId.current += 1;
    };
  }, [loadNotifications, requestVersion]);

  const refreshPage = () => {
    setRequestVersion((version) => version + 1);
  };

  const openNotification = async (notification) => {
    if (!notification.isRead) {
      setActionId(notification._id);
      try {
        await markNotificationRead(notification._id);
      } catch {
        setError("This notification could not be marked as read.");
        setActionId("");
        return;
      }
      setActionId("");
    }
    const reminderId =
      notification.reminderId?._id || notification.reminderId;
    if (reminderId) {
      navigate(`/reminders?reminderId=${encodeURIComponent(reminderId)}`);
    } else {
      navigate("/notifications");
    }
  };

  const markAllRead = async () => {
    setActionId("all");
    setError("");
    try {
      await markAllNotificationsRead();
      setNotice("All notifications marked as read.");
      refreshPage();
    } catch {
      setError("Unable to mark all notifications as read. Please retry.");
    } finally {
      setActionId("");
    }
  };

  const removeNotification = async (notification) => {
    if (!window.confirm("Delete this notification?")) return;
    setActionId(notification._id);
    setError("");
    try {
      await deleteNotification(notification._id);
      setNotice("Notification deleted.");
      refreshPage();
    } catch {
      setError("Unable to delete this notification. Please retry.");
    } finally {
      setActionId("");
    }
  };

  const clearRead = async () => {
    if (!window.confirm("Clear all read notifications?")) return;
    setActionId("clear-read");
    setError("");
    try {
      const count = await clearReadNotifications();
      setNotice(`${count} read notification${count === 1 ? "" : "s"} cleared.`);
      refreshPage();
    } catch {
      setError("Unable to clear read notifications. Please retry.");
    } finally {
      setActionId("");
    }
  };

  const retry = () => {
    setRequestVersion((version) => version + 1);
  };

  return (
    <main className="notifications-page">
      <div className="notifications-page__inner">
        <header className="notifications-page__top">
          <Link className="notifications-page__brand" to="/dashboard">
            <span aria-hidden="true">🌱</span>
            AgriAssist
          </Link>
          <NotificationBell />
        </header>

        <section className="notifications-page__heading">
          <div>
            <p className="notifications-page__eyebrow">YOUR UPDATES</p>
            <h1>Notifications</h1>
            <p className="notifications-page__intro">
              Reminder alerts and important updates for your farm.
            </p>
          </div>
          <div className="notifications-page__count" aria-live="polite">
            <strong>{unreadCount}</strong>
            <span>unread</span>
          </div>
        </section>

        <section className="notifications-page__panel" aria-label="Notification list">
          <div className="notifications-page__toolbar">
            <div className="notifications-page__filters">
              <label>
                <span>Read status</span>
                <select
                  value={readFilter}
                  onChange={(event) => {
                    setReadFilter(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="all">All notifications</option>
                  <option value="false">Unread</option>
                  <option value="true">Read</option>
                </select>
              </label>
              <label>
                <span>Type</span>
                <select
                  value={typeFilter}
                  onChange={(event) => {
                    setTypeFilter(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All types</option>
                  {NOTIFICATION_TYPES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="notifications-page__actions">
              <button
                type="button"
                className="notifications-page__button notifications-page__button--quiet"
                disabled={!unreadCount || Boolean(actionId)}
                onClick={markAllRead}
              >
                Mark all read
              </button>
              <button
                type="button"
                className="notifications-page__button notifications-page__button--quiet"
                disabled={Boolean(actionId)}
                onClick={clearRead}
              >
                Clear read
              </button>
            </div>
          </div>

          {notice && (
            <p className="notifications-page__notice" role="status">
              {notice}
            </p>
          )}
          {error && (
            <div className="notifications-page__error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={retry}>
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <p className="notifications-page__state" role="status">
              Loading notifications…
            </p>
          ) : !error && notifications.length === 0 ? (
            <div className="notifications-page__state">
              <span className="notifications-page__empty-icon" aria-hidden="true">
                ✓
              </span>
              <h2>You’re all caught up</h2>
              <p>New reminder alerts will appear here.</p>
            </div>
          ) : (
            <ul className="notifications-page__list">
              {notifications.map((notification) => (
                <li
                  key={notification._id}
                  className={`notifications-page__item ${
                    notification.isRead
                      ? ""
                      : "notifications-page__item--unread"
                  }`}
                >
                  <button
                    type="button"
                    className="notifications-page__open"
                    disabled={actionId === notification._id}
                    onClick={() => void openNotification(notification)}
                  >
                    <span
                      className={`notifications-page__type notifications-page__type--${notification.type}`}
                    >
                      {NOTIFICATION_TYPES.find(
                        ([value]) => value === notification.type
                      )?.[1] || "Notification"}
                    </span>
                    <strong>{notification.title}</strong>
                    <span className="notifications-page__message">
                      {notification.message}
                    </span>
                    <time dateTime={notification.createdAt}>
                      {formatDate(notification.createdAt)}
                    </time>
                    {notification.archivedAt && (
                      <span className="notifications-page__archived">
                        This reminder alert is historical and is no longer active.
                      </span>
                    )}
                  </button>
                  <div className="notifications-page__item-actions">
                    {!notification.isRead && (
                      <button
                        type="button"
                        disabled={Boolean(actionId)}
                        onClick={async () => {
                          setActionId(notification._id);
                          try {
                            await markNotificationRead(notification._id);
                            refreshPage();
                          } catch {
                            setError("Unable to mark this notification as read.");
                          } finally {
                            setActionId("");
                          }
                        }}
                      >
                        Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      className="notifications-page__delete"
                      disabled={Boolean(actionId)}
                      onClick={() => void removeNotification(notification)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {!loading && !error && pagination?.total > 0 && (
            <footer className="notifications-page__pagination">
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => current - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </button>
              </div>
            </footer>
          )}
        </section>
      </div>
    </main>
  );
}

export default Notifications;
