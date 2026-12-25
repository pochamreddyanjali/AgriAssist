import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useNotifications } from "../context/notificationState";
import {
  formatNotificationTime,
  notificationTargetPath,
  unreadBadgeLabel,
} from "../utils/notificationFormat";
import "./NotificationBell.css";

function NotificationBell() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const navigate = useNavigate();
  const {
    notifications,
    unreadCount,
    loading,
    error,
    syncNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useNotifications();

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const openNotification = async (notification) => {
    if (!notification.isRead) {
      try {
        await markNotificationRead(notification._id);
      } catch {
        return;
      }
    }
    setOpen(false);
    navigate(notificationTargetPath(notification));
  };

  const markAllRead = async () => {
    try {
      await markAllNotificationsRead();
    } catch {
      // The context exposes the request error in the dropdown.
    }
  };

  return (
    <div className="notification-bell" ref={containerRef}>
      <button
        className="notification-bell__trigger"
        type="button"
        aria-label={
          unreadCount
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="notification-bell-panel"
        onClick={() => setOpen((current) => !current)}
      >
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        {unreadCount > 0 && (
          <span className="notification-bell__badge">
            {unreadBadgeLabel(unreadCount)}
          </span>
        )}
      </button>

      {open && (
        <section
          className="notification-bell__panel"
          id="notification-bell-panel"
          role="dialog"
          aria-label="Recent notifications"
        >
          <header className="notification-bell__header">
            <div>
              <h2>Notifications</h2>
              <p>{unreadCount} unread</p>
            </div>
            <button
              type="button"
              className="notification-bell__text-button"
              disabled={!unreadCount || loading}
              onClick={markAllRead}
            >
              Mark all read
            </button>
          </header>

          {error && (
            <div className="notification-bell__error" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="notification-bell__text-button"
                onClick={() => void syncNotifications()}
              >
                Retry
              </button>
            </div>
          )}

          {loading && notifications.length === 0 ? (
            <p className="notification-bell__state" role="status">
              Loading notifications…
            </p>
          ) : error && notifications.length === 0 ? (
            <p className="notification-bell__state" role="status">
              Notifications are unavailable. Retry the request above.
            </p>
          ) : notifications.length ? (
            <ul className="notification-bell__list">
              {notifications.map((notification) => (
                <li key={notification._id}>
                  <button
                    type="button"
                    className={`notification-bell__item ${
                      notification.isRead
                        ? ""
                        : "notification-bell__item--unread"
                    }`}
                    onClick={() => void openNotification(notification)}
                  >
                    <span className="notification-bell__item-copy">
                      <strong>{notification.title}</strong>
                      <span>{notification.message}</span>
                      <small>
                        {formatNotificationTime(notification.createdAt)}
                      </small>
                    </span>
                    {!notification.isRead && (
                      <span
                        className="notification-bell__unread-dot"
                        aria-label="Unread"
                      />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="notification-bell__state">
              {localStorage.getItem("token")
                ? "You’re all caught up."
                : "Sign in to view your notifications."}
            </p>
          )}

          <Link
            className="notification-bell__all-link"
            to="/notifications"
            onClick={() => setOpen(false)}
          >
            View all notifications
          </Link>
        </section>
      )}
    </div>
  );
}

export default NotificationBell;
