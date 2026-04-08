import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { LoginPage, RequireRole, roleLabel, roleToPath, useAuth } from './auth';
import {
  checkInRegistration,
  confirmPayment,
  createEvent,
  loadAdminSummary,
  loadEventRegistrations,
  loadEvents,
  loadNotifications,
  loadPendingApprovals,
  markNotificationRead,
  registerForEvent,
  runReminderSweep,
  type DashboardSummary,
  type EventSummary,
  type NotificationRecord,
  type PendingApprovalRecord,
  type RegistrationRecord,
} from './eventsApi';
import StudentPaymentPage from './StudentPaymentPage';

const roleCards = [
  {
    title: 'Students',
    description: 'Discover events, register instantly, and download certificates after participation.',
    path: '/student',
    accent: 'from-cyan-500 to-blue-600',
  },
  {
    title: 'Faculty',
    description: 'Create events, publish schedules, and monitor registrations from one place.',
    path: '/faculty',
    accent: 'from-emerald-500 to-teal-600',
  },
  {
    title: 'Administrators',
    description: 'Review attendance trends, communication status, and event performance metrics.',
    path: '/admin',
    accent: 'from-amber-500 to-orange-600',
  },
];

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function toDateTimeLocalValue(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function formatCurrency(cents: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <article className="metric-card">
      <p>{label}</p>
      <h3>{value}</h3>
    </article>
  );
}

function NotificationFeed({
  title,
  notifications,
  onMarkRead,
}: {
  title: string;
  notifications: NotificationRecord[];
  onMarkRead: (notificationId: string) => Promise<void>;
}) {
  return (
    <section className="panel-card">
      <div className="panel-heading">
        <h2>{title}</h2>
        <p>Latest automated reminders and lifecycle updates.</p>
      </div>
      <div className="event-list compact-list">
        {notifications.length === 0 ? (
          <p className="muted-note">No notifications yet.</p>
        ) : (
          notifications.map((notification) => (
            <article className="event-card" key={notification.id}>
              <div className="event-card-top">
                <div>
                  <h3>{notification.title}</h3>
                  <p>{notification.message}</p>
                </div>
                <span className="status-pill alt">{notification.type}</span>
              </div>
              <div className="inline-actions">
                <span className="muted-note">{formatDateTime(notification.sentAt)}</span>
                {!notification.readAt ? (
                  <button type="button" onClick={() => void onMarkRead(notification.id)}>
                    Mark read
                  </button>
                ) : (
                  <span className="muted-note">Read</span>
                )}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

function DashboardChrome({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { user, signOut } = useAuth();

  return (
    <section className="dashboard-page">
      <div className="dashboard-header">
        <div>
          <p className="eyebrow">EEMS platform</p>
          <h1>{title}</h1>
          <p className="lead">{description}</p>
        </div>
        {user ? (
          <div className="session-card">
            <p>
              Signed in as {user.name} ({roleLabel(user.role)})
            </p>
            <button type="button" onClick={signOut}>
              Sign out
            </button>
          </div>
        ) : null}
      </div>
      <p className="session-hint">Current access level: {user ? roleLabel(user.role) : 'Guest'}</p>
      {children}
      <NavLink className="back-link" to="/">
        Back to overview
      </NavLink>
    </section>
  );
}

function OverviewPage() {
  const { user } = useAuth();

  return (
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow">Step 3 scaffold</p>
        <h1>One platform for event creation, registration, attendance, and certificates.</h1>
        <p className="lead">
          The local event flow now covers the main lifecycle: faculty create events, students register,
          and attendance check-in generates certificates.
        </p>
        {user ? (
          <div className="session-banner">
            <p>
              Signed in as {user.name} with {roleLabel(user.role)} access.
            </p>
            <NavLink className="session-link" to={roleToPath(user.role)}>
              Open dashboard
            </NavLink>
          </div>
        ) : (
          <div className="session-banner">
            <p>Use the local sign-in page to enter the correct dashboard.</p>
            <NavLink className="session-link" to="/login">
              Sign in
            </NavLink>
          </div>
        )}
      </div>

      <div className="role-grid">
        {roleCards.map((card) => (
          <NavLink key={card.title} className="role-card" to={card.path}>
            <span className={`role-accent ${card.accent}`} />
            <h2>{card.title}</h2>
            <p>{card.description}</p>
          </NavLink>
        ))}
      </div>
    </section>
  );
}

function StudentDashboard() {
  const navigate = useNavigate();
  const { token } = useAuth();
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [myRegistrations, setMyRegistrations] = useState<RegistrationRecord[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;

    const run = async () => {
      setLoading(true);
      try {
        const [payload, notificationsPayload] = await Promise.all([
          loadEvents(token),
          loadNotifications(token),
        ]);

        if (!active) {
          return;
        }

        setEvents(payload.events);
        setMyRegistrations(payload.myRegistrations);
        setSummary(payload.summary);
        setNotifications(notificationsPayload.notifications);
      } catch (error) {
        if (active) {
          setStatus(error instanceof Error ? error.message : 'Unable to load student dashboard');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, [token]);

  const registeredEventIds = new Set(myRegistrations.map((registration) => registration.eventId));

  const refresh = async () => {
    if (!token) {
      return;
    }

    const [payload, notificationsPayload] = await Promise.all([
      loadEvents(token),
      loadNotifications(token),
    ]);
    setEvents(payload.events);
    setMyRegistrations(payload.myRegistrations);
    setSummary(payload.summary);
    setNotifications(notificationsPayload.notifications);
  };

  const handleMarkRead = async (notificationId: string) => {
    if (!token) {
      return;
    }

    await markNotificationRead(token, notificationId);
    const payload = await loadNotifications(token);
    setNotifications(payload.notifications);
  };

  const handleRegister = async (eventId: string) => {
    if (!token) {
      return;
    }

    setBusyEventId(eventId);
    setStatus('');

    try {
      await registerForEvent(token, eventId);
      await refresh();
      setStatus('Registration saved successfully.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to register for the event');
    } finally {
      setBusyEventId(null);
    }
  };

  const handlePayAndRegister = async (eventId: string) => {
    navigate(`/student/payment/${eventId}`);
  };

  return (
    <DashboardChrome
      title="Student Dashboard"
      description="Browse events, register instantly, and see attendance and certificate status in one view."
    >
      <div className="metrics-grid">
        <StatCard label="Registered events" value={summary?.registrations ?? 0} />
        <StatCard label="Attendance rate" value={`${summary?.attendanceRate ?? 0}%`} />
        <StatCard label="Certificates issued" value={summary?.certificatesIssued ?? 0} />
      </div>

      {status ? <p className="form-message success-message">{status}</p> : null}
      {loading ? <p className="muted-note">Loading student events...</p> : null}

      <div className="content-grid">
        <section className="panel-card">
          <div className="panel-heading">
            <h2>Available Events</h2>
            <p>Register for upcoming seminars and workshops.</p>
          </div>
          <div className="event-list">
            {events.map((event) => {
              const isRegistered = registeredEventIds.has(event.id);

              return (
                <article className="event-card" key={event.id}>
                  <div className="event-card-top">
                    <div>
                      <h3>{event.title}</h3>
                      <p>{event.description}</p>
                    </div>
                    <span className="status-pill">{event.status}</span>
                  </div>
                  <div className="event-meta">
                    <span>{event.location}</span>
                    <span>{formatDateTime(event.startAt)}</span>
                    <span>{event.registrationCount} registered</span>
                    <span>{event.isPaid ? formatCurrency(event.feeCents ?? 0) : 'Free event'}</span>
                  </div>
                  <div className="inline-actions">
                    {event.isPaid ? (
                      <button
                        type="button"
                        onClick={() => handlePayAndRegister(event.id)}
                        disabled={isRegistered}
                      >
                        {isRegistered
                          ? 'Registered'
                          : `Pay ${formatCurrency(event.feeCents ?? 0)} & Continue`}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRegister(event.id)}
                        disabled={busyEventId === event.id || isRegistered}
                      >
                        {isRegistered ? 'Registered' : busyEventId === event.id ? 'Saving...' : 'Register'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section className="panel-card">
          <div className="panel-heading">
            <h2>My Registrations</h2>
            <p>Track your attendance and certificate status.</p>
          </div>
          <div className="event-list">
            {myRegistrations.length === 0 ? (
              <p className="muted-note">No registrations yet.</p>
            ) : (
              myRegistrations.map((registration) => {
                const event = events.find((candidate) => candidate.id === registration.eventId);

                return (
                  <article className="event-card" key={registration.id}>
                    <div className="event-card-top">
                      <div>
                        <h3>{event?.title ?? 'Event'}</h3>
                        <p>
                          {registration.attendedAt
                            ? `Checked in on ${formatDateTime(registration.attendedAt)}`
                            : 'Awaiting attendance check-in'}
                        </p>
                      </div>
                      <span className="status-pill alt">
                        {registration.certificateUrl ? 'Certificate ready' : 'Registered'}
                      </span>
                    </div>
                    {registration.certificateUrl ? (
                      <p className="certificate-link">{registration.certificateUrl}</p>
                    ) : null}
                  </article>
                );
              })
            )}
          </div>
        </section>
      </div>

      <NotificationFeed
        title="My Notifications"
        notifications={notifications}
        onMarkRead={handleMarkRead}
      />
    </DashboardChrome>
  );
}

function FacultyDashboard() {
  const { token, user } = useAuth();
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [registrationsByEvent, setRegistrationsByEvent] = useState<Record<string, RegistrationRecord[]>>({});
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [busyRegistrationId, setBusyRegistrationId] = useState<string | null>(null);
  const [busyApprovalId, setBusyApprovalId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApprovalRecord[]>([]);
  const [form, setForm] = useState({
    title: 'Data Skills Workshop',
    description: 'A hands-on session covering practical tools for students and faculty.',
    location: 'Seminar Hall B',
    isPaid: false,
    feeCents: '0',
    startAt: toDateTimeLocalValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)),
    endAt: toDateTimeLocalValue(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000)),
  });

  const refresh = async () => {
    if (!token || !user) {
      return;
    }

    const [payload, notificationsPayload, approvalsPayload] = await Promise.all([
      loadEvents(token),
      loadNotifications(token),
      loadPendingApprovals(token),
    ]);
    const ownedEvents = payload.events.filter((event) => event.organizerId === user.id);
    const registrationsMapEntries = await Promise.all(
      ownedEvents.map(async (event) => {
        const response = await loadEventRegistrations(token, event.id);
        return [event.id, response.registrations] as const;
      }),
    );

    setEvents(ownedEvents);
    setSummary(payload.summary);
    setRegistrationsByEvent(Object.fromEntries(registrationsMapEntries));
    setNotifications(notificationsPayload.notifications);
    setPendingApprovals(approvalsPayload.approvals);
  };

  useEffect(() => {
    if (!token || !user) {
      return;
    }

    let active = true;

    const run = async () => {
      setLoading(true);
      try {
        const [payload, notificationsPayload, approvalsPayload] = await Promise.all([
          loadEvents(token),
          loadNotifications(token),
          loadPendingApprovals(token),
        ]);
        const ownedEvents = payload.events.filter((event) => event.organizerId === user.id);
        const registrationsMapEntries = await Promise.all(
          ownedEvents.map(async (event) => {
            const response = await loadEventRegistrations(token, event.id);
            return [event.id, response.registrations] as const;
          }),
        );

        if (!active) {
          return;
        }

        setEvents(ownedEvents);
        setSummary(payload.summary);
        setRegistrationsByEvent(Object.fromEntries(registrationsMapEntries));
        setNotifications(notificationsPayload.notifications);
        setPendingApprovals(approvalsPayload.approvals);
      } catch (error) {
        if (active) {
          setStatus(error instanceof Error ? error.message : 'Unable to load faculty dashboard');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, [token, user]);

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!token) {
      return;
    }

    setStatus('');

    try {
      await createEvent(token, {
        title: form.title,
        description: form.description,
        location: form.location,
        isPaid: form.isPaid,
        feeCents: form.isPaid ? Number(form.feeCents || '0') : null,
        startAt: new Date(form.startAt).toISOString(),
        endAt: new Date(form.endAt).toISOString(),
      });
      await refresh();
      setStatus('Event published successfully.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to publish the event');
    }
  };

  const handleCheckIn = async (registrationId: string) => {
    if (!token) {
      return;
    }

    setBusyRegistrationId(registrationId);
    setStatus('');

    try {
      await checkInRegistration(token, registrationId);
      await refresh();
      setStatus('Attendance recorded and certificate issued.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to check in the attendee');
    } finally {
      setBusyRegistrationId(null);
    }
  };

  const handleRunReminders = async () => {
    if (!token) {
      return;
    }

    setStatus('');

    try {
      const result = await runReminderSweep(token, 'OWNED');
      await refresh();
      setStatus(`Reminder sweep completed. Generated ${result.generated} reminder notification(s).`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to run reminder sweep');
    }
  };

  const handleMarkRead = async (notificationId: string) => {
    if (!token) {
      return;
    }

    await markNotificationRead(token, notificationId);
    const payload = await loadNotifications(token);
    setNotifications(payload.notifications);
  };

  const handleApprovePayment = async (paymentId: string) => {
    if (!token) {
      return;
    }

    setBusyApprovalId(paymentId);
    setStatus('');

    try {
      await confirmPayment(token, paymentId);
      await refresh();
      setStatus('Payment approved and student registration activated.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to approve payment');
    } finally {
      setBusyApprovalId(null);
    }
  };

  return (
    <DashboardChrome
      title="Faculty Dashboard"
      description="Create events, review registrations, and record attendance from a single local workflow."
    >
      <div className="metrics-grid">
        <StatCard label="Events created" value={summary?.eventsCreated ?? 0} />
        <StatCard label="Registrations" value={summary?.registrations ?? 0} />
        <StatCard label="Attendance rate" value={`${summary?.attendanceRate ?? 0}%`} />
        <StatCard label="Pending approvals" value={pendingApprovals.length} />
        <StatCard label="Unread notifications" value={notifications.filter((item) => !item.readAt).length} />
      </div>

      {status ? <p className="form-message success-message">{status}</p> : null}
      {loading ? <p className="muted-note">Loading faculty workspace...</p> : null}

      <div className="content-grid">
        <section className="panel-card">
          <div className="panel-heading">
            <h2>Create Event</h2>
            <p>Publish a new seminar or workshop.</p>
          </div>
          <div className="inline-actions toolbar-actions">
            <button type="button" onClick={handleRunReminders}>
              Run reminders now
            </button>
          </div>
          <form className="form-grid" onSubmit={handleCreate}>
            <label>
              Title
              <input
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                type="text"
              />
            </label>
            <label>
              Description
              <textarea
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                rows={4}
              />
            </label>
            <label>
              Location
              <input
                value={form.location}
                onChange={(event) => setForm({ ...form, location: event.target.value })}
                type="text"
              />
            </label>
            <label className="checkbox-label">
              <input
                checked={form.isPaid}
                onChange={(event) => setForm({ ...form, isPaid: event.target.checked })}
                type="checkbox"
              />
              This is a paid event
            </label>
            {form.isPaid ? (
              <label>
                Fee (in paisa)
                <input
                  value={form.feeCents}
                  onChange={(event) => setForm({ ...form, feeCents: event.target.value })}
                  type="number"
                  min={0}
                />
              </label>
            ) : null}
            <label>
              Start time
              <input
                value={form.startAt}
                onChange={(event) => setForm({ ...form, startAt: event.target.value })}
                type="datetime-local"
              />
            </label>
            <label>
              End time
              <input
                value={form.endAt}
                onChange={(event) => setForm({ ...form, endAt: event.target.value })}
                type="datetime-local"
              />
            </label>
            <button type="submit">Publish event</button>
          </form>
        </section>

        <section className="panel-card">
          <div className="panel-heading">
            <h2>My Events</h2>
            <p>Review registrations and mark attendance.</p>
          </div>
          <div className="event-list">
            {events.length === 0 ? (
              <p className="muted-note">No faculty-created events yet.</p>
            ) : (
              events.map((event) => {
                const registrations = registrationsByEvent[event.id] ?? [];

                return (
                  <article className="event-card" key={event.id}>
                    <div className="event-card-top">
                      <div>
                        <h3>{event.title}</h3>
                        <p>{event.description}</p>
                      </div>
                      <span className="status-pill">{event.registrationCount} registered</span>
                    </div>
                    <div className="event-meta">
                      <span>{event.location}</span>
                      <span>{formatDateTime(event.startAt)}</span>
                      <span>{event.attendanceCount} attended</span>
                      <span>{event.isPaid ? formatCurrency(event.feeCents ?? 0) : 'Free event'}</span>
                    </div>
                    <div className="registration-roster">
                      {registrations.length === 0 ? (
                        <p className="muted-note">No registrations yet.</p>
                      ) : (
                        registrations.map((registration) => (
                          <div className="registration-row" key={registration.id}>
                            <div>
                              <strong>{registration.userName}</strong>
                              <p>{registration.userEmail}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCheckIn(registration.id)}
                              disabled={Boolean(registration.attendedAt) || busyRegistrationId === registration.id}
                            >
                              {registration.attendedAt
                                ? 'Checked in'
                                : busyRegistrationId === registration.id
                                  ? 'Saving...'
                                  : 'Check in'}
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        <section className="panel-card">
          <div className="panel-heading">
            <h2>Pending Payment Approvals</h2>
            <p>Confirm paid registrations before students are officially registered.</p>
          </div>
          <div className="event-list">
            {pendingApprovals.length === 0 ? (
              <p className="muted-note">No pending approvals.</p>
            ) : (
              pendingApprovals.map((approval) => (
                <article className="event-card" key={approval.paymentId}>
                  <div className="event-card-top">
                    <div>
                      <h3>{approval.eventTitle}</h3>
                      <p>
                        {approval.userName} ({approval.userEmail})
                      </p>
                    </div>
                    <span className="status-pill alt">{formatCurrency(approval.amount)}</span>
                  </div>
                  <div className="event-meta">
                    <span>{formatDateTime(approval.paidAt)}</span>
                    <span>{approval.method}</span>
                  </div>
                  <div className="inline-actions">
                    <button
                      type="button"
                      onClick={() => handleApprovePayment(approval.paymentId)}
                      disabled={busyApprovalId === approval.paymentId}
                    >
                      {busyApprovalId === approval.paymentId ? 'Approving...' : 'Approve payment'}
                    </button>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>
      </div>

      <NotificationFeed
        title="Faculty Notifications"
        notifications={notifications}
        onMarkRead={handleMarkRead}
      />
    </DashboardChrome>
  );
}

function AdminDashboard() {
  const { token } = useAuth();
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [summary, setSummary] = useState<{
    events: number;
    registrations: number;
    attendanceRate: number;
    certificatesIssued: number;
    upcomingEvents: number;
    paidRegistrations: number;
    revenueCents: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;

    const run = async () => {
      setLoading(true);
      try {
        const [eventsPayload, summaryPayload, notificationsPayload] = await Promise.all([
          loadEvents(token),
          loadAdminSummary(token),
          loadNotifications(token),
        ]);

        if (!active) {
          return;
        }

        setEvents(eventsPayload.events);
        setSummary(summaryPayload.summary);
        setNotifications(notificationsPayload.notifications);
      } catch (error) {
        if (active) {
          setStatus(error instanceof Error ? error.message : 'Unable to load analytics');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void run();

    return () => {
      active = false;
    };
  }, [token]);

  const handleRunAllReminders = async () => {
    if (!token) {
      return;
    }

    setStatus('');

    try {
      const result = await runReminderSweep(token, 'ALL');
      const notificationsPayload = await loadNotifications(token);
      setNotifications(notificationsPayload.notifications);
      setStatus(`Campus-wide reminder sweep completed with ${result.generated} generated reminders.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to run reminders');
    }
  };

  const handleMarkRead = async (notificationId: string) => {
    if (!token) {
      return;
    }

    await markNotificationRead(token, notificationId);
    const payload = await loadNotifications(token);
    setNotifications(payload.notifications);
  };

  return (
    <DashboardChrome
      title="Administrator Dashboard"
      description="Monitor event health, registration activity, and attendance performance across the campus."
    >
      <div className="metrics-grid">
        <StatCard label="All events" value={summary?.events ?? 0} />
        <StatCard label="Registrations" value={summary?.registrations ?? 0} />
        <StatCard label="Certificates issued" value={summary?.certificatesIssued ?? 0} />
        <StatCard label="Upcoming events" value={summary?.upcomingEvents ?? 0} />
        <StatCard label="Paid registrations" value={summary?.paidRegistrations ?? 0} />
        <StatCard label="Revenue" value={formatCurrency(summary?.revenueCents ?? 0)} />
        <StatCard label="Unread notifications" value={notifications.filter((item) => !item.readAt).length} />
      </div>

      {status ? <p className="form-message success-message">{status}</p> : null}
      {loading ? <p className="muted-note">Loading analytics...</p> : null}

      <div className="inline-actions toolbar-actions">
        <button type="button" onClick={handleRunAllReminders}>
          Run reminders for all events
        </button>
      </div>

      <section className="panel-card">
        <div className="panel-heading">
          <h2>Event Overview</h2>
          <p>Track publication, attendance, and registration across all events.</p>
        </div>
        <div className="event-list compact-list">
          {events.map((event) => (
            <article className="event-card" key={event.id}>
              <div className="event-card-top">
                <div>
                  <h3>{event.title}</h3>
                  <p>{event.organizerName}</p>
                </div>
                <span className="status-pill alt">{event.status}</span>
              </div>
              <div className="event-meta">
                <span>{event.location}</span>
                <span>{formatDateTime(event.startAt)}</span>
                <span>{event.registrationCount} registrations</span>
                <span>{event.attendanceCount} attended</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <NotificationFeed
        title="Admin Notifications"
        notifications={notifications}
        onMarkRead={handleMarkRead}
      />
    </DashboardChrome>
  );
}

export default function App() {
  return (
    <div className="app-frame">
      <header className="topbar">
        <div>
          <p className="eyebrow">Campus event management</p>
          <h1>EEMS</h1>
        </div>
        <nav className="topnav" aria-label="Primary">
          <NavLink to="/">Home</NavLink>
          <NavLink to="/login">Sign in</NavLink>
          <NavLink to="/student">Student</NavLink>
          <NavLink to="/faculty">Faculty</NavLink>
          <NavLink to="/admin">Admin</NavLink>
        </nav>
      </header>

      <main className="content-shell">
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/student"
            element={
              <RequireRole role="STUDENT">
                <StudentDashboard />
              </RequireRole>
            }
          />
          <Route
            path="/student/payment/:eventId"
            element={
              <RequireRole role="STUDENT">
                <StudentPaymentPage />
              </RequireRole>
            }
          />
          <Route
            path="/faculty"
            element={
              <RequireRole role="FACULTY">
                <FacultyDashboard />
              </RequireRole>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireRole role="ADMIN">
                <AdminDashboard />
              </RequireRole>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
