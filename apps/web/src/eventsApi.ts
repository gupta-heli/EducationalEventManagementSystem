export type EventSummary = {
  id: string;
  title: string;
  description: string;
  location: string;
  isPaid: boolean;
  feeCents: number | null;
  startAt: string;
  endAt: string;
  status: 'DRAFT' | 'PUBLISHED' | 'COMPLETED' | 'CANCELLED';
  organizerId: string;
  organizerName: string;
  createdAt: string;
  registrationCount: number;
  attendanceCount: number;
};

export type RegistrationRecord = {
  id: string;
  eventId: string;
  userId: string;
  userName: string;
  userEmail: string;
  status: 'REGISTERED' | 'WAITLISTED' | 'CANCELLED';
  registeredAt: string;
  attendedAt: string | null;
  certificateUrl: string | null;
};

export type NotificationRecord = {
  id: string;
  userId: string;
  eventId: string | null;
  type: 'REMINDER' | 'ANNOUNCEMENT' | 'CERTIFICATE' | 'SYSTEM';
  title: string;
  message: string;
  sentAt: string;
  readAt: string | null;
};

export type DashboardSummary = {
  eventsCreated: number;
  registrations: number;
  attendanceRate: number;
  certificatesIssued: number;
};

export type EventsResponse = {
  ok: true;
  events: EventSummary[];
  myRegistrations: RegistrationRecord[];
  summary: DashboardSummary;
};

export type EventResponse = {
  ok: true;
  event: EventSummary;
};

export type RegistrationResponse = {
  ok: true;
  registration: RegistrationRecord;
};

export type RegistrationsResponse = {
  ok: true;
  registrations: RegistrationRecord[];
};

export type AdminSummaryResponse = {
  ok: true;
  summary: {
    events: number;
    registrations: number;
    attendanceRate: number;
    certificatesIssued: number;
    upcomingEvents: number;
    paidRegistrations: number;
    revenueCents: number;
  };
};

export type NotificationsResponse = {
  ok: true;
  notifications: NotificationRecord[];
};

export type ReminderRunResponse = {
  ok: true;
  generated: number;
  scope: 'OWNED' | 'ALL';
};

type EventCreatePayload = {
  title: string;
  description: string;
  location: string;
  isPaid: boolean;
  feeCents?: number | null;
  startAt: string;
  endAt: string;
};

export type PaymentResponse = {
  ok: true;
  payment: {
    id: string;
    amount: number;
    status: 'PENDING' | 'SUCCESS' | 'FAILED';
    method: 'MOCK_CARD' | 'MOCK_UPI' | 'OFFLINE';
    paidAt: string | null;
  };
  registration: RegistrationRecord;
};

export type PaymentConfigResponse = {
  ok: true;
  keyId: string | null;
  provider: 'razorpay';
};

export type PaymentInitiateResponse = {
  ok: true;
  paymentId: string;
  orderId: string;
  amount: number;
  currency: 'INR';
  keyId: string;
};

export type PaymentVerifyResponse = {
  ok: true;
  status: 'PENDING_APPROVAL';
  message: string;
};

export type PendingApprovalRecord = {
  paymentId: string;
  eventId: string;
  eventTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  amount: number;
  paidAt: string;
  method: 'MOCK_CARD' | 'MOCK_UPI' | 'OFFLINE';
};

export type PendingApprovalsResponse = {
  ok: true;
  approvals: PendingApprovalRecord[];
};

const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3001';

async function readResponse<T>(response: Response): Promise<T> {
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.message ?? 'Request failed');
  }

  return payload as T;
}

function authHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
  };
}

export async function loadEvents(token: string) {
  const response = await fetch(`${apiBaseUrl}/api/events`, {
    headers: authHeaders(token),
  });

  return readResponse<EventsResponse>(response);
}

export async function loadEventRegistrations(token: string, eventId: string) {
  const response = await fetch(`${apiBaseUrl}/api/events/${eventId}/registrations`, {
    headers: authHeaders(token),
  });

  return readResponse<RegistrationsResponse>(response);
}

export async function createEvent(token: string, payload: EventCreatePayload) {
  const response = await fetch(`${apiBaseUrl}/api/events`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });

  return readResponse<EventResponse>(response);
}

export async function registerForEvent(token: string, eventId: string) {
  const response = await fetch(`${apiBaseUrl}/api/events/${eventId}/register`, {
    method: 'POST',
    headers: authHeaders(token),
  });

  return readResponse<RegistrationResponse>(response);
}

export async function payAndRegisterForEvent(
  token: string,
  eventId: string,
  method: 'MOCK_CARD' | 'MOCK_UPI' | 'OFFLINE',
) {
  const response = await fetch(`${apiBaseUrl}/api/events/${eventId}/pay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify({ method }),
  });

  return readResponse<PaymentResponse>(response);
}

export async function getPaymentConfig() {
  const response = await fetch(`${apiBaseUrl}/api/payments/config`);
  return readResponse<PaymentConfigResponse>(response);
}

export async function initiatePayment(token: string, eventId: string) {
  const response = await fetch(`${apiBaseUrl}/api/events/${eventId}/payment/initiate`, {
    method: 'POST',
    headers: authHeaders(token),
  });

  return readResponse<PaymentInitiateResponse>(response);
}

export async function verifyPayment(
  token: string,
  eventId: string,
  payload: {
    paymentId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
    method: 'MOCK_CARD' | 'MOCK_UPI' | 'OFFLINE';
  },
) {
  const response = await fetch(`${apiBaseUrl}/api/events/${eventId}/payment/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });

  return readResponse<PaymentVerifyResponse>(response);
}

export async function loadPendingApprovals(token: string) {
  const response = await fetch(`${apiBaseUrl}/api/payments/pending-approvals`, {
    headers: authHeaders(token),
  });

  return readResponse<PendingApprovalsResponse>(response);
}

export async function confirmPayment(token: string, paymentId: string) {
  const response = await fetch(`${apiBaseUrl}/api/payments/${paymentId}/confirm`, {
    method: 'POST',
    headers: authHeaders(token),
  });

  return readResponse<RegistrationResponse>(response);
}

export async function checkInRegistration(token: string, registrationId: string) {
  const response = await fetch(`${apiBaseUrl}/api/registrations/${registrationId}/check-in`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify({ registrationId }),
  });

  return readResponse<RegistrationResponse>(response);
}

export async function loadAdminSummary(token: string) {
  const response = await fetch(`${apiBaseUrl}/api/admin/summary`, {
    headers: authHeaders(token),
  });

  return readResponse<AdminSummaryResponse>(response);
}

export async function loadNotifications(token: string) {
  const response = await fetch(`${apiBaseUrl}/api/notifications`, {
    headers: authHeaders(token),
  });

  return readResponse<NotificationsResponse>(response);
}

export async function markNotificationRead(token: string, notificationId: string) {
  const response = await fetch(`${apiBaseUrl}/api/notifications/${notificationId}/read`, {
    method: 'POST',
    headers: authHeaders(token),
  });

  return readResponse<{ ok: true }>(response);
}

export async function runReminderSweep(token: string, scope: 'OWNED' | 'ALL') {
  const response = await fetch(`${apiBaseUrl}/api/notifications/reminders/run`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify({ scope }),
  });

  return readResponse<ReminderRunResponse>(response);
}
