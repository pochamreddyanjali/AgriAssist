import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { Link, useSearchParams } from "react-router-dom";
import { API_BASE_URL } from "../config/api";
import { useNotifications } from "../context/notificationState";
import {
  localDateBoundaryToBackend,
  localDateString,
  localDateTimeToBackend,
  toLocalReminderFields,
} from "../utils/reminderDateTime";
import "./Reminders.css";

const PAGE_SIZE = 12;
const CROP_PAGE_SIZE = 12;
const ACTIVITY_TYPES = [
  "Irrigation",
  "Fertilizer",
  "Pesticide",
  "Harvesting",
  "General",
];
const PRIORITIES = ["Low", "Medium", "High"];
const STATUSES = ["Pending", "Completed", "Skipped", "Overdue", "Cancelled"];
const HISTORY_STATUSES = ["Completed", "Skipped", "Cancelled"];

const authConfig = () => {
  const token = localStorage.getItem("token");
  return {
    withCredentials: false,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  };
};

const emptyForm = () => ({
  title: "",
  cropId: "",
  activityType: "General",
  description: "",
  dueDate: localDateString(),
  dueTime: "",
  priority: "Medium",
  isRecurring: false,
  recurrenceFrequency: "Daily",
  recurrenceInterval: "",
  recurrenceEndDate: "",
});

const cropIdOf = (reminder) =>
  String(reminder?.cropId?._id || reminder?.cropId || "");

const errorMessage = (error, fallback) =>
  error.response?.data?.message || fallback;

const dateLabel = (dateValue) => {
  if (!dateValue) return "—";
  const { date } = toLocalReminderFields(dateValue, null);
  if (!date) return "—";
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const timestampLabel = (dateValue) =>
  dateValue
    ? new Date(dateValue).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

const localDueLabel = (reminder) => {
  const { date, time } = toLocalReminderFields(
    reminder.dueDate,
    reminder.dueTime
  );
  if (!date) return "Date unavailable";
  return `${dateLabel(date)}${time ? ` · ${time}` : " · Any time"}`;
};

const recurrenceLabel = (reminder) => {
  if (!reminder.isRecurring) return "One time";
  if (reminder.recurrenceFrequency === "Custom") {
    const interval = reminder.recurrenceInterval || 1;
    return `Every ${interval} day${interval === 1 ? "" : "s"}`;
  }
  const labels = {
    Daily: "Every day",
    Weekly: "Every week",
    Monthly: "Every month",
  };
  return labels[reminder.recurrenceFrequency] || "Recurring";
};

const selectedOccurrence = (reminder, eventName) =>
  (reminder.occurrenceHistory || []).find(
    (event) =>
      event.occurrenceNumber === reminder.occurrenceNumber &&
      event.event === eventName
  );

function ReminderModal({ title, onClose, children, className = "" }) {
  return (
    <div
      className="rem-modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className={`rem-modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rem-modal-title"
      >
        <header className="rem-modal-header">
          <h2 id="rem-modal-title">{title}</h2>
          <button
            type="button"
            className="rem-icon-button"
            aria-label="Close dialog"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function Reminders() {
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedReminderId = searchParams.get("reminderId");
  const { syncNotifications } = useNotifications();
  const [reminders, setReminders] = useState([]);
  const [summary, setSummary] = useState(null);
  const [summaryCounts, setSummaryCounts] = useState({
    dueToday: 0,
    upcoming: 0,
  });
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [activeView, setActiveView] = useState("today");
  const [historyStatus, setHistoryStatus] = useState("all");
  const [filters, setFilters] = useState({
    search: "",
    cropId: "",
    activityType: "",
    status: "",
    priority: "",
    startDate: "",
    endDate: "",
    sortOrder: "asc",
  });
  const [crops, setCrops] = useState([]);
  const [cropNames, setCropNames] = useState({});
  const [cropPagination, setCropPagination] = useState(null);
  const [cropSearch, setCropSearch] = useState("");
  const [cropPage, setCropPage] = useState(1);
  const [cropLoading, setCropLoading] = useState(false);
  const [cropError, setCropError] = useState("");
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedReminder, setSelectedReminder] = useState(null);
  const [completionTarget, setCompletionTarget] = useState(null);
  const [completionNotes, setCompletionNotes] = useState("");
  const [actionInProgress, setActionInProgress] = useState("");
  const titleRef = useRef(null);
  const listRequestId = useRef(0);
  const summaryRequestId = useRef(0);
  const cropRequestId = useRef(0);
  const handledLinkedReminderId = useRef("");

  const cropNameById = useMemo(
    () =>
      new Map(
        crops.map((crop) => [String(crop._id), crop.cropName])
      ),
    [crops]
  );

  const closeModal = useCallback(() => {
    setFormOpen(false);
    setSelectedReminder(null);
    setCompletionTarget(null);
    setFormError("");
  }, []);

  const modalOpen = formOpen || Boolean(selectedReminder) || Boolean(completionTarget);
  useEffect(() => {
    if (!modalOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !saving && !actionInProgress) closeModal();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [actionInProgress, closeModal, modalOpen, saving]);

  useEffect(() => {
    if (formOpen) titleRef.current?.focus();
  }, [formOpen]);

  const loadCrops = useCallback(async () => {
    const requestId = ++cropRequestId.current;
    setCropLoading(true);
    setCropError("");
    try {
      const params = {
        page: cropPage,
        limit: CROP_PAGE_SIZE,
        ...(cropSearch.trim() ? { cropName: cropSearch.trim() } : {}),
      };
      const response = await axios.get(`${API_BASE_URL}/crops`, {
        ...authConfig(),
        params,
      });
      if (requestId === cropRequestId.current) {
        setCrops(response.data.crops || []);
        setCropPagination(response.data.pagination || null);
      }
    } catch (error) {
      if (requestId === cropRequestId.current) {
        setCropError(errorMessage(error, "Unable to load crops."));
      }
    } finally {
      if (requestId === cropRequestId.current) setCropLoading(false);
    }
  }, [cropPage, cropSearch]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadCrops();
    });
    return () => {
      active = false;
      cropRequestId.current += 1;
    };
  }, [loadCrops]);

  const baseParams = useCallback(() => {
    const params = {
      limit: PAGE_SIZE,
      sortOrder: filters.sortOrder,
    };
    if (filters.search.trim()) params.search = filters.search.trim();
    if (filters.cropId) params.cropId = filters.cropId;
    if (filters.activityType) params.activityType = filters.activityType;
    if (filters.priority) params.priority = filters.priority;
    if (filters.startDate) {
      params.startDate = localDateBoundaryToBackend(filters.startDate);
    }
    if (filters.endDate) {
      params.endDate = localDateBoundaryToBackend(filters.endDate, true);
    }
    return params;
  }, [filters]);

  const fetchHistoryPage = useCallback(
    async (params) => {
      if (historyStatus !== "all") {
        const response = await axios.get(`${API_BASE_URL}/reminders`, {
          ...authConfig(),
          params: { ...params, page, status: historyStatus },
        });
        return {
          reminders: response.data.reminders || [],
          pagination: response.data.pagination || null,
        };
      }

      const requiredCount = page * PAGE_SIZE;
      const statusResults = await Promise.all(
        HISTORY_STATUSES.map(async (status) => {
          const records = [];
          let total = 0;
          let statusPage = 1;
          let totalPages = 1;
          while (records.length < requiredCount && statusPage <= totalPages) {
            const response = await axios.get(`${API_BASE_URL}/reminders`, {
              ...authConfig(),
              params: {
                ...params,
                page: statusPage,
                limit: PAGE_SIZE,
                status,
              },
            });
            records.push(...(response.data.reminders || []));
            total = response.data.pagination?.total || 0;
            totalPages = response.data.pagination?.totalPages || 1;
            statusPage += 1;
          }
          return { records, total };
        })
      );
      const allRecords = statusResults.flatMap((result) => result.records);
      allRecords.sort((left, right) => {
        const leftDate = new Date(left.dueDate).getTime();
        const rightDate = new Date(right.dueDate).getTime();
        return filters.sortOrder === "asc"
          ? leftDate - rightDate
          : rightDate - leftDate;
      });
      const start = (page - 1) * PAGE_SIZE;
      return {
        reminders: allRecords.slice(start, start + PAGE_SIZE),
        pagination: {
          total: statusResults.reduce((total, result) => total + result.total, 0),
          page,
          limit: PAGE_SIZE,
          totalPages:
            Math.ceil(
              statusResults.reduce((total, result) => total + result.total, 0) /
                PAGE_SIZE
            ) || 1,
        },
      };
    },
    [filters.sortOrder, historyStatus, page]
  );

  const loadReminders = useCallback(async () => {
    const requestId = ++listRequestId.current;
    setLoading(true);
    setListError("");
    const params = { ...baseParams(), page };
    try {
      let responseData;
      if (activeView === "history") {
        const historyPage = await fetchHistoryPage(params);
        responseData = historyPage;
      } else {
        let endpoint = "/reminders";
        if (activeView === "today") {
          const today = localDateString();
          params.startDate = localDateBoundaryToBackend(today);
          params.endDate = localDateBoundaryToBackend(today, true);
        } else if (activeView === "upcoming") {
          endpoint = "/reminders/upcoming";
          const tomorrow = new Date();
          tomorrow.setDate(tomorrow.getDate() + 1);
          const tomorrowString = localDateString(tomorrow);
          params.startDate = localDateBoundaryToBackend(tomorrowString);
        } else if (activeView === "overdue") {
          endpoint = "/reminders/overdue";
        }
        if (activeView === "all" && filters.status) {
          params.status = filters.status;
        }
        if (
          activeView === "today" &&
          filters.status
        ) {
          params.status = filters.status;
        }
        const response = await axios.get(`${API_BASE_URL}${endpoint}`, {
          ...authConfig(),
          params,
        });
        responseData = {
          reminders: response.data.reminders || [],
          pagination: response.data.pagination || null,
        };
      }
      if (requestId === listRequestId.current) {
        setReminders(responseData.reminders || []);
        setPagination(responseData.pagination || null);
      }
    } catch (error) {
      if (requestId === listRequestId.current) {
        setReminders([]);
        setPagination(null);
        setListError(errorMessage(error, "Unable to load reminders."));
      }
    } finally {
      if (requestId === listRequestId.current) setLoading(false);
    }
  }, [
    activeView,
    baseParams,
    fetchHistoryPage,
    filters.status,
    page,
  ]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadReminders();
    });
    return () => {
      active = false;
      listRequestId.current += 1;
    };
  }, [loadReminders, refreshVersion]);

  const loadSummary = useCallback(async () => {
    const requestId = ++summaryRequestId.current;
    setSummaryError("");
    try {
      const today = localDateString();
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const todayStart = localDateBoundaryToBackend(today);
      const todayEnd = localDateBoundaryToBackend(today, true);
      const [summaryResponse, pendingToday, overdueToday, upcomingResponse] =
        await Promise.all([
          axios.get(`${API_BASE_URL}/reminders/summary`, authConfig()),
          axios.get(`${API_BASE_URL}/reminders`, {
            ...authConfig(),
            params: {
              startDate: todayStart,
              endDate: todayEnd,
              status: "Pending",
              page: 1,
              limit: 1,
            },
          }),
          axios.get(`${API_BASE_URL}/reminders`, {
            ...authConfig(),
            params: {
              startDate: todayStart,
              endDate: todayEnd,
              status: "Overdue",
              page: 1,
              limit: 1,
            },
          }),
          axios.get(`${API_BASE_URL}/reminders/upcoming`, {
            ...authConfig(),
            params: {
              startDate: localDateBoundaryToBackend(localDateString(tomorrow)),
              page: 1,
              limit: 1,
            },
          }),
        ]);
      if (requestId === summaryRequestId.current) {
        setSummary(summaryResponse.data.summary || null);
        setSummaryCounts({
          dueToday:
            (pendingToday.data.pagination?.total || 0) +
            (overdueToday.data.pagination?.total || 0),
          upcoming: upcomingResponse.data.pagination?.total || 0,
        });
      }
    } catch (error) {
      if (requestId === summaryRequestId.current) {
        setSummaryError(errorMessage(error, "Unable to load reminder summary."));
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadSummary();
    });
    return () => {
      active = false;
      summaryRequestId.current += 1;
    };
  }, [loadSummary, refreshVersion]);

  useEffect(() => {
    const ids = [
      ...new Set(
        reminders
          .map(cropIdOf)
          .filter((id) => id && !cropNameById.has(id) && !cropNames[id])
      ),
    ];
    if (!ids.length) return undefined;
    let active = true;
    Promise.all(
      ids.map(async (id) => {
        try {
          const response = await axios.get(`${API_BASE_URL}/crops/${id}`, authConfig());
          return [id, response.data.crop?.cropName || "Crop unavailable"];
        } catch {
          return [id, "Crop unavailable"];
        }
      })
    ).then((entries) => {
      if (active) {
        setCropNames((current) => ({ ...current, ...Object.fromEntries(entries) }));
      }
    });
    return () => {
      active = false;
    };
  }, [cropNameById, cropNames, reminders]);

  const getCropName = (reminder) => {
    const id = cropIdOf(reminder);
    if (!id) return "Unlinked";
    return (
      reminder.cropId?.cropName ||
      cropNameById.get(id) ||
      cropNames[id] ||
      "Loading crop…"
    );
  };

  const selectedCropName =
    (form.cropId && (cropNames[form.cropId] || cropNameById.get(form.cropId))) ||
    "";

  const resetFilters = () => {
    setFilters({
      search: "",
      cropId: "",
      activityType: "",
      status: "",
      priority: "",
      startDate: "",
      endDate: "",
      sortOrder: "asc",
    });
    setPage(1);
    setHistoryStatus("all");
    setCropSearch("");
    setCropPage(1);
  };

  const changeFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
    setPage(1);
  };

  const changeView = (view) => {
    setActiveView(view);
    setPage(1);
    setListError("");
  };

  const openCreateForm = () => {
    setEditingId(null);
    setForm(emptyForm());
    setFormError("");
    setFormOpen(true);
    setSelectedReminder(null);
  };

  const openEditForm = async (reminder) => {
    setFormError("");
    setListError("");
    try {
      const response = await axios.get(
        `${API_BASE_URL}/reminders/${reminder._id}`,
        authConfig()
      );
      const fullReminder = response.data.reminder;
      const due = toLocalReminderFields(fullReminder.dueDate, fullReminder.dueTime);
      const cropId = cropIdOf(fullReminder);
      if (cropId && !cropNameById.has(cropId) && !cropNames[cropId]) {
        try {
          const cropResponse = await axios.get(
            `${API_BASE_URL}/crops/${cropId}`,
            authConfig()
          );
          const crop = cropResponse.data.crop;
          setCropNames((current) => ({
            ...current,
            [cropId]: crop?.cropName || "Crop unavailable",
          }));
        } catch {
          setCropNames((current) => ({ ...current, [cropId]: "Crop unavailable" }));
        }
      }
      setEditingId(fullReminder._id);
      setForm({
        title: fullReminder.title || "",
        cropId,
        activityType: fullReminder.activityType || "General",
        description: fullReminder.description || "",
        dueDate: due.date || "",
        dueTime: due.time || "",
        priority: fullReminder.priority || "Medium",
        isRecurring: Boolean(fullReminder.isRecurring),
        recurrenceFrequency:
          fullReminder.recurrenceFrequency === "None"
            ? "Daily"
            : fullReminder.recurrenceFrequency || "Daily",
        recurrenceInterval: fullReminder.recurrenceInterval ?? "",
        recurrenceEndDate: fullReminder.recurrenceEndDate
          ? toLocalReminderFields(fullReminder.recurrenceEndDate, null).date
          : "",
      });
      setFormOpen(true);
      setSelectedReminder(null);
    } catch (error) {
      setListError(errorMessage(error, "Unable to load reminder for editing."));
    }
  };

  const updateForm = (event) => {
    const { name, value, type, checked } = event.target;
    setForm((current) => ({
      ...current,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const submitForm = async (event) => {
    event.preventDefault();
    setFormError("");
    if (!form.title.trim()) {
      setFormError("Enter a reminder title.");
      return;
    }
    if (form.activityType !== "General" && !form.cropId) {
      setFormError("Choose a crop for this activity reminder.");
      return;
    }
    const dateTime = localDateTimeToBackend(form.dueDate, form.dueTime);
    if (!dateTime) {
      setFormError("Choose a valid local date and time.");
      return;
    }
    if (
      form.isRecurring &&
      form.recurrenceFrequency === "Custom" &&
      (!Number.isInteger(Number(form.recurrenceInterval)) ||
        Number(form.recurrenceInterval) <= 0)
    ) {
      setFormError("Enter a whole number of days greater than zero.");
      return;
    }
    let recurrenceEndDate = null;
    if (form.isRecurring && form.recurrenceEndDate) {
      recurrenceEndDate = localDateBoundaryToBackend(
        form.recurrenceEndDate,
        true
      );
      if (!recurrenceEndDate) {
        setFormError("Choose a valid recurrence end date.");
        return;
      }
      if (new Date(recurrenceEndDate) < new Date(dateTime.dueDate)) {
        setFormError("The recurrence end date cannot be before the due date.");
        return;
      }
    }

    const payload = {
      title: form.title.trim(),
      cropId: form.cropId || null,
      activityType: form.activityType,
      description: form.description.trim(),
      ...dateTime,
      priority: form.priority,
      isRecurring: form.isRecurring,
      recurrenceFrequency: form.isRecurring ? form.recurrenceFrequency : "None",
      recurrenceInterval:
        form.isRecurring && form.recurrenceFrequency === "Custom"
          ? Number(form.recurrenceInterval)
          : null,
      recurrenceEndDate,
    };

    setSaving(true);
    try {
      if (editingId) {
        await axios.put(
          `${API_BASE_URL}/reminders/${editingId}`,
          payload,
          authConfig()
        );
        setNotice("Reminder updated.");
      } else {
        await axios.post(`${API_BASE_URL}/reminders`, payload, authConfig());
        setNotice("Reminder created.");
      }
      setFormOpen(false);
      setEditingId(null);
      setRefreshVersion((current) => current + 1);
      void syncNotifications();
    } catch (error) {
      setFormError(errorMessage(error, "Unable to save reminder."));
    } finally {
      setSaving(false);
    }
  };

  const openDetails = async (reminder) => {
    try {
      const response = await axios.get(
        `${API_BASE_URL}/reminders/${reminder._id}`,
        authConfig()
      );
      setSelectedReminder({
        ...response.data.reminder,
        nextOccurrence: response.data.nextOccurrence || null,
      });
      setFormOpen(false);
    } catch (error) {
      setListError(errorMessage(error, "Unable to load reminder details."));
    }
  };

  useEffect(() => {
    if (!linkedReminderId) {
      handledLinkedReminderId.current = "";
      return undefined;
    }
    if (handledLinkedReminderId.current === linkedReminderId) {
      return undefined;
    }

    handledLinkedReminderId.current = linkedReminderId;
    let active = true;
    const loadLinkedReminder = async () => {
      setListError("");
      try {
        const response = await axios.get(
          `${API_BASE_URL}/reminders/${encodeURIComponent(linkedReminderId)}`,
          authConfig()
        );
        if (active) {
          setSelectedReminder({
            ...response.data.reminder,
            nextOccurrence: response.data.nextOccurrence || null,
          });
          setFormOpen(false);
        }
      } catch (error) {
        if (active) {
          setListError(
            errorMessage(
              error,
              "This reminder is no longer available."
            )
          );
        }
      } finally {
        if (active) {
          const nextParams = new URLSearchParams(searchParams);
          nextParams.delete("reminderId");
          setSearchParams(nextParams, { replace: true });
        }
      }
    };

    void loadLinkedReminder();
    return () => {
      active = false;
    };
  }, [linkedReminderId, searchParams, setSearchParams]);

  const runAction = async (reminder, action, body = {}) => {
    setActionInProgress(reminder._id);
    setListError("");
    setNotice("");
    try {
      if (action === "delete") {
        await axios.delete(
          `${API_BASE_URL}/reminders/${reminder._id}`,
          authConfig()
        );
        setNotice("Reminder deleted.");
      } else {
        await axios.patch(
          `${API_BASE_URL}/reminders/${reminder._id}/${action}`,
          body,
          authConfig()
        );
        const messages = {
          complete: "Reminder completed.",
          skip: "Reminder skipped.",
          cancel: "Reminder cancelled.",
        };
        setNotice(messages[action]);
      }
      setCompletionTarget(null);
      setCompletionNotes("");
      setSelectedReminder(null);
      setRefreshVersion((current) => current + 1);
      void syncNotifications();
    } catch (error) {
      setListError(errorMessage(error, "Unable to update reminder."));
    } finally {
      setActionInProgress("");
    }
  };

  const confirmDelete = (reminder) => {
    const seriesNotice =
      reminder.isRecurring && reminder.seriesId
        ? " Future pending occurrences will also be cancelled."
        : "";
    if (window.confirm(`Delete "${reminder.title}"?${seriesNotice}`)) {
      runAction(reminder, "delete");
    }
  };

  const confirmSkip = (reminder) => {
    const recurrenceNote = reminder.isRecurring
      ? " This series will not schedule another occurrence."
      : "";
    if (window.confirm(`Skip "${reminder.title}"?${recurrenceNote}`)) {
      runAction(reminder, "skip");
    }
  };

  const confirmCancel = (reminder) => {
    if (window.confirm(`Cancel "${reminder.title}" and stop its recurrence?`)) {
      runAction(reminder, "cancel");
    }
  };

  const openComplete = (reminder) => {
    setCompletionTarget(reminder);
    setCompletionNotes("");
  };

  const viewTabs = [
    ["today", "Today"],
    ["upcoming", "Upcoming"],
    ["overdue", "Overdue"],
    ["all", "All reminders"],
    ["history", "History"],
  ];

  const dueTodayCount = summaryCounts.dueToday;
  const upcomingCount = summaryCounts.upcoming;

  const historyEvents = selectedReminder?.occurrenceHistory || [];
  const scheduledEvent =
    historyEvents.find(
      (entry) =>
        entry.occurrenceNumber === selectedReminder?.occurrenceNumber &&
        entry.event === "Scheduled"
    ) ||
    historyEvents.find(
      (entry) => entry.occurrenceNumber === 1 && entry.event === "Scheduled"
    );
  return (
    <main className="rem-page">
      <div className="rem-shell">
        <header className="rem-header">
          <div>
            <Link to="/dashboard" className="rem-back">
              ← Dashboard
            </Link>
            <span className="rem-eyebrow">Farm planning</span>
            <h1>Reminders</h1>
            <p>Keep important field tasks on time and in one place.</p>
          </div>
          <button
            type="button"
            className="rem-button rem-button--primary"
            onClick={openCreateForm}
          >
            <span aria-hidden="true">＋</span> New reminder
          </button>
        </header>

        {notice && (
          <div className="rem-alert rem-alert--success" role="status">
            {notice}
          </div>
        )}
        {listError && (
          <div className="rem-alert rem-alert--error" role="alert">
            <span>{listError}</span>
            <button
              type="button"
              className="rem-text-button"
              onClick={() => setRefreshVersion((current) => current + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {summaryError && (
          <div className="rem-alert rem-alert--error" role="alert">
            <span>{summaryError}</span>
            <button type="button" className="rem-text-button" onClick={loadSummary}>
              Retry summary
            </button>
          </div>
        )}
        {cropError && (
          <div className="rem-alert rem-alert--error" role="alert">
            <span>{cropError}</span>
            <button type="button" className="rem-text-button" onClick={loadCrops}>
              Retry crops
            </button>
          </div>
        )}

        <section className="rem-summary" aria-label="Reminder summary">
          <article className="rem-summary-card rem-summary-card--total">
            <span>Total reminders</span>
            <strong>{summary?.total ?? "—"}</strong>
            <small>Across all your crops</small>
          </article>
          <article>
            <span>Due today</span>
            <strong>{summary ? dueTodayCount : "—"}</strong>
            <small>Still to take care of</small>
          </article>
          <article>
            <span>Upcoming</span>
            <strong>{summary ? upcomingCount : "—"}</strong>
            <small>From tomorrow onward</small>
          </article>
          <article>
            <span>Overdue</span>
            <strong>{summary?.overdue ?? "—"}</strong>
            <small>Needs attention</small>
          </article>
          <article>
            <span>Completed</span>
            <strong>{summary?.completed ?? "—"}</strong>
            <small>Kept in your history</small>
          </article>
        </section>

        <section className="rem-panel">
          <div className="rem-panel-heading">
            <div>
              <h2>Reminder schedule</h2>
              <p>Search, filter and manage your reminders.</p>
            </div>
            {pagination && (
              <span className="rem-record-count">{pagination.total} records</span>
            )}
          </div>

          <div className="rem-tabs" role="tablist" aria-label="Reminder views">
            {viewTabs.map(([view, label]) => (
              <button
                type="button"
                role="tab"
                aria-selected={activeView === view}
                className={activeView === view ? "is-active" : ""}
                key={view}
                onClick={() => changeView(view)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="rem-filters">
            <label className="rem-filter-search">
              <span className="sr-only">Search reminders</span>
              <input
                type="search"
                placeholder="Search title or description"
                value={filters.search}
                onChange={(event) => changeFilter("search", event.target.value)}
              />
            </label>
            <div className="rem-crop-filter">
              <label>
                <span className="sr-only">Search crops</span>
                <input
                  type="search"
                  placeholder="Find crop"
                  value={cropSearch}
                  onChange={(event) => {
                    setCropSearch(event.target.value);
                    setCropPage(1);
                  }}
                />
              </label>
              <label>
                <span className="sr-only">Filter by crop</span>
                <select
                  value={filters.cropId}
                  onChange={(event) =>
                    changeFilter("cropId", event.target.value)
                  }
                >
                  <option value="">All crops</option>
                  {filters.cropId &&
                    cropNames[filters.cropId] &&
                    !crops.some(
                      (crop) => String(crop._id) === filters.cropId
                    ) && (
                      <option value={filters.cropId}>
                        {cropNames[filters.cropId]}
                      </option>
                    )}
                  {crops.map((crop) => (
                    <option key={crop._id} value={crop._id}>
                      {crop.cropName}
                    </option>
                  ))}
                </select>
              </label>
              {cropPagination?.totalPages > 1 && (
                <div className="rem-crop-filter-pages">
                  <button
                    type="button"
                    className="rem-text-button"
                    disabled={cropPage <= 1 || cropLoading}
                    onClick={() => setCropPage((current) => current - 1)}
                  >
                    Previous crops
                  </button>
                  <span>{cropPagination.page}/{cropPagination.totalPages}</span>
                  <button
                    type="button"
                    className="rem-text-button"
                    disabled={cropPage >= cropPagination.totalPages || cropLoading}
                    onClick={() => setCropPage((current) => current + 1)}
                  >
                    More crops
                  </button>
                </div>
              )}
            </div>
            <label>
              <span className="sr-only">Filter by activity type</span>
              <select
                value={filters.activityType}
                onChange={(event) =>
                  changeFilter("activityType", event.target.value)
                }
              >
                <option value="">All activity types</option>
                {ACTIVITY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            {activeView !== "upcoming" && activeView !== "overdue" && (
              <label>
                <span className="sr-only">Filter by status</span>
                <select
                  value={
                    activeView === "history"
                      ? historyStatus
                      : filters.status
                  }
                  onChange={(event) => {
                    if (activeView === "history") {
                      setHistoryStatus(event.target.value);
                      setPage(1);
                    } else {
                      changeFilter("status", event.target.value);
                    }
                  }}
                >
                  {activeView === "history" ? (
                    <>
                      <option value="all">All history</option>
                      {HISTORY_STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </>
                  ) : (
                    <>
                      <option value="">All statuses</option>
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </label>
            )}
            <label>
              <span className="sr-only">Filter by priority</span>
              <select
                value={filters.priority}
                onChange={(event) => changeFilter("priority", event.target.value)}
              >
                <option value="">All priorities</option>
                {PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority} priority
                  </option>
                ))}
              </select>
            </label>
            {activeView !== "today" && (
              <>
                <label>
                  <span className="sr-only">Filter from date</span>
                  <input
                    type="date"
                    value={filters.startDate}
                    onChange={(event) =>
                      changeFilter("startDate", event.target.value)
                    }
                  />
                </label>
                <label>
                  <span className="sr-only">Filter to date</span>
                  <input
                    type="date"
                    value={filters.endDate}
                    onChange={(event) =>
                      changeFilter("endDate", event.target.value)
                    }
                  />
                </label>
              </>
            )}
            <label>
              <span className="sr-only">Sort by due date</span>
              <select
                value={filters.sortOrder}
                onChange={(event) => changeFilter("sortOrder", event.target.value)}
              >
                <option value="asc">Soonest first</option>
                <option value="desc">Latest first</option>
              </select>
            </label>
            <button
              type="button"
              className="rem-button rem-button--quiet"
              onClick={resetFilters}
            >
              Clear filters
            </button>
          </div>

          {loading ? (
            <div className="rem-state" role="status">
              <span className="rem-spinner" aria-hidden="true" />
              Loading reminders…
            </div>
          ) : listError ? null : reminders.length === 0 ? (
            <div className="rem-state rem-state--empty">
              <span className="rem-empty-icon" aria-hidden="true">✓</span>
              <strong>
                {activeView === "history"
                  ? "No reminder history yet"
                  : activeView === "today"
                    ? "Nothing due today"
                    : "No reminders found"}
              </strong>
              <span>
                {activeView === "today"
                  ? "Your field schedule is clear for now."
                  : "Create a reminder or adjust your filters."}
              </span>
              {activeView !== "history" && (
                <button
                  type="button"
                  className="rem-button rem-button--primary"
                  onClick={openCreateForm}
                >
                  Create a reminder
                </button>
              )}
            </div>
          ) : (
            <div className="rem-card-list">
              {reminders.map((reminder) => {
                const isActionable = ["Pending", "Overdue"].includes(
                  reminder.status
                );
                const isBusy = Boolean(actionInProgress);
                const scheduled =
                  (reminder.occurrenceHistory || []).find(
                    (event) =>
                      event.occurrenceNumber === 1 &&
                      event.event === "Scheduled"
                  ) || null;
                const completed =
                  selectedOccurrence(reminder, "Completed") ||
                  (reminder.completedAt
                    ? { occurredAt: reminder.completedAt }
                    : null);
                return (
                  <article className="rem-card" key={reminder._id}>
                    <div className="rem-card-main">
                      <div className="rem-card-heading">
                        <div>
                          <span
                            className={`rem-type-badge rem-type-badge--${reminder.activityType.toLowerCase()}`}
                          >
                            {reminder.activityType}
                          </span>
                          <h3>{reminder.title}</h3>
                        </div>
                        <span
                          className={`rem-status rem-status--${reminder.status.toLowerCase()}`}
                        >
                          {reminder.status}
                        </span>
                      </div>
                      <div className="rem-card-meta">
                        <span><b>Crop</b>{getCropName(reminder)}</span>
                        <span><b>Due</b>{localDueLabel(reminder)}</span>
                        <span><b>Priority</b>{reminder.priority}</span>
                        <span><b>Repeat</b>{recurrenceLabel(reminder)}</span>
                      </div>
                      {reminder.description && (
                        <p className="rem-description">{reminder.description}</p>
                      )}
                      {activeView === "history" && (
                        <div className="rem-history-preview">
                          <span>
                            Original: {timestampLabel(scheduled?.dueDate)}
                          </span>
                          {completed && (
                            <span>
                              Completed: {timestampLabel(completed.occurredAt)}
                            </span>
                          )}
                          {reminder.completionNotes && (
                            <span>Note: {reminder.completionNotes}</span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="rem-card-actions">
                      <button
                        type="button"
                        className="rem-button rem-button--quiet"
                        disabled={isBusy}
                        onClick={() => openDetails(reminder)}
                      >
                        View
                      </button>
                      {isActionable && (
                        <>
                          <button
                            type="button"
                            className="rem-button rem-button--quiet"
                            disabled={isBusy}
                            onClick={() => openEditForm(reminder)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="rem-button rem-button--complete"
                            disabled={isBusy}
                            onClick={() => openComplete(reminder)}
                          >
                            ✓ Complete
                          </button>
                          <button
                            type="button"
                            className="rem-button rem-button--quiet"
                            disabled={isBusy}
                            onClick={() => confirmSkip(reminder)}
                          >
                            Skip
                          </button>
                          <button
                            type="button"
                            className="rem-button rem-button--quiet"
                            disabled={isBusy}
                            onClick={() => confirmCancel(reminder)}
                          >
                            Cancel
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="rem-button rem-button--danger"
                        disabled={isBusy}
                        onClick={() => confirmDelete(reminder)}
                      >
                        Delete
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {pagination?.totalPages > 1 && (
            <div className="rem-pagination">
              <span>
                {pagination.total} reminders · Page {pagination.page} of{" "}
                {pagination.totalPages}
              </span>
              <div>
                <button
                  type="button"
                  className="rem-button rem-button--quiet"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((current) => current - 1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="rem-button rem-button--quiet"
                  disabled={page >= pagination.totalPages || loading}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {formOpen && (
        <ReminderModal
          title={editingId ? "Edit reminder" : "Create a reminder"}
          onClose={() => {
            if (!saving) closeModal();
          }}
          className="rem-modal--form"
        >
          <form className="rem-form" onSubmit={submitForm}>
            {formError && (
              <div className="rem-alert rem-alert--error" role="alert">
                {formError}
              </div>
            )}
            <label>
              Reminder title
              <input
                ref={titleRef}
                name="title"
                required
                maxLength="160"
                value={form.title}
                onChange={updateForm}
                placeholder="e.g. Water the west field"
              />
            </label>
            <div className="rem-form-grid">
              <label>
                Activity type
                <select
                  name="activityType"
                  value={form.activityType}
                  onChange={updateForm}
                >
                  {ACTIVITY_TYPES.map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </label>
              <label>
                Priority
                <select
                  name="priority"
                  value={form.priority}
                  onChange={updateForm}
                >
                  {PRIORITIES.map((priority) => (
                    <option key={priority} value={priority}>{priority}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Crop
              <span className="rem-field-hint">
                Required for Irrigation, Fertilizer, Pesticide and Harvesting.
              </span>
              <input
                type="search"
                value={cropSearch}
                onChange={(event) => {
                  setCropSearch(event.target.value);
                  setCropPage(1);
                }}
                placeholder="Search your crops"
                aria-label="Search available crops"
              />
              <select
                name="cropId"
                value={form.cropId}
                required={form.activityType !== "General"}
                onChange={(event) => {
                  const cropId = event.target.value;
                  const crop = crops.find(
                    (option) => String(option._id) === cropId
                  );
                  if (crop) {
                    setCropNames((current) => ({
                      ...current,
                      [cropId]: crop.cropName,
                    }));
                  }
                  setForm((current) => ({ ...current, cropId }));
                }}
              >
                <option value="">
                  {form.activityType === "General"
                    ? "No crop (optional)"
                    : "Choose a crop"}
                </option>
                {form.cropId &&
                  !crops.some(
                    (crop) => String(crop._id) === form.cropId
                  ) && (
                    <option value={form.cropId}>
                      {selectedCropName || "Selected crop"}
                    </option>
                  )}
                {crops.map((crop) => (
                  <option key={crop._id} value={crop._id}>
                    {crop.cropName} · {crop.status}
                  </option>
                ))}
              </select>
              {cropLoading && <small className="rem-field-hint">Loading crops…</small>}
              {cropPagination?.totalPages > 1 && (
                <span className="rem-crop-pages">
                  <button
                    type="button"
                    className="rem-text-button"
                    disabled={cropPage <= 1 || cropLoading}
                    onClick={() => setCropPage((current) => current - 1)}
                  >
                    Previous crops
                  </button>
                  <span>
                    Page {cropPagination.page} of {cropPagination.totalPages}
                  </span>
                  <button
                    type="button"
                    className="rem-text-button"
                    disabled={cropPage >= cropPagination.totalPages || cropLoading}
                    onClick={() => setCropPage((current) => current + 1)}
                  >
                    More crops
                  </button>
                </span>
              )}
            </label>
            <label>
              Description
              <textarea
                name="description"
                rows="3"
                maxLength="2000"
                value={form.description}
                onChange={updateForm}
                placeholder="Add helpful details (optional)"
              />
            </label>
            <div className="rem-form-grid">
              <label>
                Due date
                <input
                  name="dueDate"
                  type="date"
                  required
                  value={form.dueDate}
                  onChange={updateForm}
                />
              </label>
              <label>
                Due time <span className="rem-optional">(optional)</span>
                <input
                  name="dueTime"
                  type="time"
                  value={form.dueTime}
                  onChange={updateForm}
                />
              </label>
            </div>
            <label className="rem-recurring-toggle">
              <input
                name="isRecurring"
                type="checkbox"
                checked={form.isRecurring}
                onChange={updateForm}
              />
              <span>
                <strong>Repeat this reminder</strong>
                <small>Create the next occurrence when this one is completed.</small>
              </span>
            </label>
            {form.isRecurring && (
              <div className="rem-recurrence-fields">
                <div className="rem-form-grid">
                  <label>
                    Repeat
                    <select
                      name="recurrenceFrequency"
                      value={form.recurrenceFrequency}
                      onChange={updateForm}
                    >
                      <option value="Daily">Every day</option>
                      <option value="Weekly">Every week</option>
                      <option value="Monthly">Every month</option>
                      <option value="Custom">Custom interval</option>
                    </select>
                  </label>
                  {form.recurrenceFrequency === "Custom" && (
                    <label>
                      Every (days)
                      <input
                        name="recurrenceInterval"
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={form.recurrenceInterval}
                        onChange={updateForm}
                      />
                    </label>
                  )}
                  <label>
                    End date <span className="rem-optional">(optional)</span>
                    <input
                      name="recurrenceEndDate"
                      type="date"
                      min={form.dueDate}
                      value={form.recurrenceEndDate}
                      onChange={updateForm}
                    />
                  </label>
                </div>
                <p className="rem-recurrence-help">
                  {form.recurrenceFrequency === "Custom"
                    ? `Every ${form.recurrenceInterval || "—"} day${Number(form.recurrenceInterval) === 1 ? "" : "s"}`
                    : recurrenceLabel({
                        isRecurring: true,
                        recurrenceFrequency: form.recurrenceFrequency,
                      })}
                  . The API stores recurrence in UTC without a time-zone identifier. Daylight-saving changes, or monthly dates near a UTC date boundary, can shift the local schedule.
                </p>
              </div>
            )}
            <div className="rem-modal-actions">
              <button
                type="button"
                className="rem-button rem-button--quiet"
                disabled={saving}
                onClick={closeModal}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rem-button rem-button--primary"
                disabled={saving}
              >
                {saving ? "Saving…" : editingId ? "Save changes" : "Create reminder"}
              </button>
            </div>
          </form>
        </ReminderModal>
      )}

      {selectedReminder && (
        <ReminderModal title="Reminder details" onClose={closeModal}>
          <div className="rem-detail-content">
            <div className="rem-detail-title">
              <span
                className={`rem-type-badge rem-type-badge--${selectedReminder.activityType.toLowerCase()}`}
              >
                {selectedReminder.activityType}
              </span>
              <h3>{selectedReminder.title}</h3>
              <span
                className={`rem-status rem-status--${selectedReminder.status.toLowerCase()}`}
              >
                {selectedReminder.status}
              </span>
            </div>
            <div className="rem-detail-grid">
              <article><span>Crop</span><strong>{getCropName(selectedReminder)}</strong></article>
              <article><span>Due date and time</span><strong>{localDueLabel(selectedReminder)}</strong></article>
              <article><span>Priority</span><strong>{selectedReminder.priority}</strong></article>
              <article><span>Recurrence</span><strong>{recurrenceLabel(selectedReminder)}</strong></article>
            </div>
            {selectedReminder.description && (
              <section className="rem-detail-block">
                <h4>Description</h4>
                <p>{selectedReminder.description}</p>
              </section>
            )}
            <section className="rem-detail-block">
              <h4>Occurrence history</h4>
              <dl className="rem-history-facts">
                <div>
                  <dt>Original scheduled date</dt>
                  <dd>{timestampLabel(scheduledEvent?.dueDate)}</dd>
                </div>
                {selectedReminder.completedAt && (
                  <div>
                    <dt>Completed</dt>
                    <dd>{timestampLabel(selectedReminder.completedAt)}</dd>
                  </div>
                )}
                {selectedReminder.completionNotes && (
                  <div>
                    <dt>Completion notes</dt>
                    <dd>{selectedReminder.completionNotes}</dd>
                  </div>
                )}
                {selectedReminder.recurrenceEndDate && (
                  <div>
                    <dt>Recurrence ends</dt>
                    <dd>{dateLabel(selectedReminder.recurrenceEndDate)}</dd>
                  </div>
                )}
                {selectedReminder.nextOccurrence && (
                  <div>
                    <dt>Next occurrence</dt>
                    <dd>{timestampLabel(selectedReminder.nextOccurrence.dueDate || selectedReminder.nextOccurrence)}</dd>
                  </div>
                )}
              </dl>
              {historyEvents.length > 0 ? (
                <ol className="rem-history-list">
                  {historyEvents.map((entry, index) => (
                    <li key={`${entry.occurrenceNumber}-${entry.event}-${index}`}>
                      <span className="rem-history-dot" aria-hidden="true" />
                      <div>
                        <strong>
                          {entry.event} · occurrence {entry.occurrenceNumber}
                        </strong>
                        <span>
                          {timestampLabel(entry.occurredAt)}
                          {entry.notes ? ` · ${entry.notes}` : ""}
                        </span>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="rem-field-hint">No occurrence events recorded yet.</p>
              )}
            </section>
            <div className="rem-modal-actions">
              {["Pending", "Overdue"].includes(selectedReminder.status) && (
                <button
                  type="button"
                  className="rem-button rem-button--primary"
                  disabled={Boolean(actionInProgress)}
                  onClick={() => openComplete(selectedReminder)}
                >
                  ✓ Complete
                </button>
              )}
              <button
                type="button"
                className="rem-button rem-button--quiet"
                onClick={closeModal}
              >
                Close
              </button>
            </div>
          </div>
        </ReminderModal>
      )}

      {completionTarget && (
        <ReminderModal
          title="Complete reminder"
          onClose={() => {
            if (!actionInProgress) setCompletionTarget(null);
          }}
        >
          <form
            className="rem-form"
            onSubmit={(event) => {
              event.preventDefault();
              runAction(completionTarget, "complete", {
                completionNotes: completionNotes.trim(),
              });
            }}
          >
            <p>
              Mark <strong>{completionTarget.title}</strong> as completed.
              {completionTarget.isRecurring &&
                " Completing it will schedule the next occurrence if it is within the end date."}
            </p>
            <label>
              Completion notes <span className="rem-optional">(optional)</span>
              <textarea
                rows="3"
                maxLength="1000"
                value={completionNotes}
                onChange={(event) => setCompletionNotes(event.target.value)}
                placeholder="What did you complete?"
              />
            </label>
            <div className="rem-modal-actions">
              <button
                type="button"
                className="rem-button rem-button--quiet"
                disabled={Boolean(actionInProgress)}
                onClick={() => setCompletionTarget(null)}
              >
                Keep pending
              </button>
              <button
                type="submit"
                className="rem-button rem-button--primary"
                disabled={Boolean(actionInProgress)}
              >
                {actionInProgress ? "Saving…" : "Mark completed"}
              </button>
            </div>
          </form>
        </ReminderModal>
      )}
    </main>
  );
}

export default Reminders;
