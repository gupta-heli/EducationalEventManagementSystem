import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { createHmac, randomUUID } from 'crypto';
import Razorpay from 'razorpay';
import { z } from 'zod';
import { prisma } from './prisma';

type Role = 'STUDENT' | 'FACULTY' | 'ADMIN';

type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type EventStatus = 'DRAFT' | 'PUBLISHED' | 'COMPLETED' | 'CANCELLED';

type EventRecord = {
  id: string;
  title: string;
  description: string;
  location: string;
  isPaid: boolean;
  feeCents: number | null;
  startAt: string;
  endAt: string;
  status: EventStatus;
  organizerId: string;
  organizerName: string;
  createdAt: string;
};

type RegistrationRecord = {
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

type DashboardSummary = {
  eventsCreated: number;
  registrations: number;
  attendanceRate: number;
  certificatesIssued: number;
};

type AdminSummary = {
  events: number;
  registrations: number;
  attendanceRate: number;
  certificatesIssued: number;
  upcomingEvents: number;
  paidRegistrations: number;
  revenueCents: number;
};

type NotificationRecord = {
  id: string;
  userId: string;
  eventId: string | null;
  type: 'REMINDER' | 'ANNOUNCEMENT' | 'CERTIFICATE' | 'SYSTEM';
  title: string;
  message: string;
  sentAt: string;
  readAt: string | null;
};

type PaymentMethod = 'MOCK_CARD' | 'MOCK_UPI' | 'OFFLINE';

type PaymentRecord = {
  id: string;
  userId: string;
  eventId: string;
  amount: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  method: PaymentMethod;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  razorpaySignature: string | null;
  paidAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
};

type PendingApprovalRecord = {
  paymentId: string;
  eventId: string;
  eventTitle: string;
  userId: string;
  userName: string;
  userEmail: string;
  amount: number;
  paidAt: string;
  method: PaymentMethod;
};

const mockUsers: Array<AuthUser & { password: string }> = [
  {
    id: 'user-student',
    name: 'Aarav Student',
    email: 'student@eems.local',
    role: 'STUDENT',
    password: 'Student123!',
  },
  {
    id: 'user-faculty',
    name: 'Dr. Meera Faculty',
    email: 'faculty@eems.local',
    role: 'FACULTY',
    password: 'Faculty123!',
  },
  {
    id: 'user-admin',
    name: 'Rohan Admin',
    email: 'admin@eems.local',
    role: 'ADMIN',
    password: 'Admin123!',
  },
];

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const eventCreateSchema = z.object({
  title: z.string().min(3),
  description: z.string().min(10),
  location: z.string().min(2),
  isPaid: z.boolean().default(false),
  feeCents: z.number().int().nonnegative().nullable().optional(),
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
});

const registrationCheckInSchema = z.object({
  registrationId: z.string().min(1),
});

const reminderRunSchema = z.object({
  scope: z.enum(['OWNED', 'ALL']).default('OWNED'),
});

const paymentSchema = z.object({
  method: z.enum(['MOCK_CARD', 'MOCK_UPI', 'OFFLINE']).default('MOCK_CARD'),
});

const paymentVerifySchema = z.object({
  paymentId: z.string().min(1),
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
  method: z.enum(['MOCK_CARD', 'MOCK_UPI', 'OFFLINE']).default('MOCK_CARD'),
});

const events: EventRecord[] = [
  {
    id: 'event-tech-talk',
    title: 'AI in Campus Operations',
    description: 'A practical seminar on applying AI to attendance, reporting, and support workflows.',
    location: 'Auditorium A',
    isPaid: false,
    feeCents: null,
    startAt: '2026-04-18T10:00:00.000Z',
    endAt: '2026-04-18T12:00:00.000Z',
    status: 'PUBLISHED',
    organizerId: 'user-faculty',
    organizerName: 'Dr. Meera Faculty',
    createdAt: '2026-04-08T09:00:00.000Z',
  },
  {
    id: 'event-workshop-cloud',
    title: 'Cloud Workshop for Beginners',
    description: 'Hands-on workshop covering deployment basics, tooling, and project collaboration.',
    location: 'Lab 204',
    isPaid: true,
    feeCents: 49900,
    startAt: '2026-04-22T13:00:00.000Z',
    endAt: '2026-04-22T16:00:00.000Z',
    status: 'PUBLISHED',
    organizerId: 'user-faculty',
    organizerName: 'Dr. Meera Faculty',
    createdAt: '2026-04-08T09:15:00.000Z',
  },
];

const registrations: RegistrationRecord[] = [];
const notifications: NotificationRecord[] = [];
const payments: PaymentRecord[] = [];

const razorpayKeyId = process.env.RAZORPAY_KEY_ID;
const razorpayKeySecret = process.env.RAZORPAY_KEY_SECRET;
const razorpayClient =
  razorpayKeyId && razorpayKeySecret
    ? new Razorpay({
        key_id: razorpayKeyId,
        key_secret: razorpayKeySecret,
      })
    : null;

function getRazorpayClient() {
  return razorpayClient;
}

function verifyRazorpaySignature(orderId: string, paymentId: string, signature: string) {
  if (!razorpayKeySecret) {
    return false;
  }

  const body = `${orderId}|${paymentId}`;
  const expected = createHmac('sha256', razorpayKeySecret).update(body).digest('hex');
  return expected === signature;
}

const sampleEvents: EventRecord[] = [...events];
let dbMode: 'unknown' | 'enabled' | 'disabled' = 'unknown';
let dbBaselineSeeded = false;

function getUserFromToken(token: string) {
  const userId = token.replace('local-session-', '');
  return mockUsers.find((candidate) => candidate.id === userId) ?? null;
}

function getSessionUser(request: FastifyRequest) {
  const authHeader = request.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    return null;
  }

  return getUserFromToken(authHeader.slice('Bearer '.length));
}

function buildEventSummary(event: EventRecord) {
  const eventRegistrations = registrations.filter((registration) => registration.eventId === event.id);

  return {
    ...event,
    registrationCount: eventRegistrations.length,
    attendanceCount: eventRegistrations.filter((registration) => registration.attendedAt).length,
  };
}

function buildDashboardSummary(userId: string): DashboardSummary {
  const ownedEvents = events.filter((event) => event.organizerId === userId);
  const userRegistrations = registrations.filter((registration) => registration.userId === userId);
  const attendedCount = userRegistrations.filter((registration) => registration.attendedAt).length;

  return {
    eventsCreated: ownedEvents.length,
    registrations: userRegistrations.length,
    attendanceRate: userRegistrations.length === 0 ? 0 : Math.round((attendedCount / userRegistrations.length) * 100),
    certificatesIssued: userRegistrations.filter((registration) => registration.certificateUrl).length,
  };
}

function buildAdminSummary(): AdminSummary {
  const totalRegistrations = registrations.length;
  const attendedRegistrations = registrations.filter((registration) => registration.attendedAt).length;
  const successfulPayments = payments.filter((payment) => payment.status === 'SUCCESS');

  return {
    events: events.length,
    registrations: totalRegistrations,
    attendanceRate: totalRegistrations === 0 ? 0 : Math.round((attendedRegistrations / totalRegistrations) * 100),
    certificatesIssued: registrations.filter((registration) => registration.certificateUrl).length,
    upcomingEvents: events.filter((event) => event.status === 'PUBLISHED').length,
    paidRegistrations: successfulPayments.length,
    revenueCents: successfulPayments.reduce((sum, payment) => sum + payment.amount, 0),
  };
}

function toEventRecord(dbEvent: {
  id: string;
  title: string;
  description: string;
  location: string;
  isPaid: boolean;
  feeCents: number | null;
  startAt: Date;
  endAt: Date;
  status: EventStatus;
  organizerId: string;
  createdAt: Date;
  organizer: { name: string };
  registrations: Array<{ attendance: { id: string } | null }>;
}) {
  return {
    id: dbEvent.id,
    title: dbEvent.title,
    description: dbEvent.description,
    location: dbEvent.location,
    isPaid: dbEvent.isPaid,
    feeCents: dbEvent.feeCents,
    startAt: dbEvent.startAt.toISOString(),
    endAt: dbEvent.endAt.toISOString(),
    status: dbEvent.status,
    organizerId: dbEvent.organizerId,
    organizerName: dbEvent.organizer.name,
    createdAt: dbEvent.createdAt.toISOString(),
    registrationCount: dbEvent.registrations.length,
    attendanceCount: dbEvent.registrations.filter((registration) => Boolean(registration.attendance)).length,
  };
}

function toRegistrationRecord(dbRegistration: {
  id: string;
  eventId: string;
  userId: string;
  status: 'REGISTERED' | 'WAITLISTED' | 'CANCELLED';
  registeredAt: Date;
  user: { name: string; email: string };
  attendance: { checkInAt: Date } | null;
  certificate: { certificateUrl: string } | null;
}) {
  return {
    id: dbRegistration.id,
    eventId: dbRegistration.eventId,
    userId: dbRegistration.userId,
    userName: dbRegistration.user.name,
    userEmail: dbRegistration.user.email,
    status: dbRegistration.status,
    registeredAt: dbRegistration.registeredAt.toISOString(),
    attendedAt: dbRegistration.attendance?.checkInAt.toISOString() ?? null,
    certificateUrl: dbRegistration.certificate?.certificateUrl ?? null,
  };
}

function toNotificationRecord(dbNotification: {
  id: string;
  userId: string | null;
  eventId: string | null;
  type: 'REMINDER' | 'ANNOUNCEMENT' | 'CERTIFICATE' | 'SYSTEM';
  title: string;
  message: string;
  sentAt: Date;
  readAt: Date | null;
}) {
  return {
    id: dbNotification.id,
    userId: dbNotification.userId ?? '',
    eventId: dbNotification.eventId,
    type: dbNotification.type,
    title: dbNotification.title,
    message: dbNotification.message,
    sentAt: dbNotification.sentAt.toISOString(),
    readAt: dbNotification.readAt?.toISOString() ?? null,
  };
}

async function createNotification(params: {
  userId: string;
  eventId?: string;
  type: 'REMINDER' | 'ANNOUNCEMENT' | 'CERTIFICATE' | 'SYSTEM';
  title: string;
  message: string;
}) {
  const dbReady = await canUseDatabase();

  if (dbReady) {
    try {
      await prisma.notification.create({
        data: {
          userId: params.userId,
          eventId: params.eventId,
          type: params.type,
          title: params.title,
          message: params.message,
        },
      });
      return;
    } catch {
      // Fallback to memory below.
    }
  }

  notifications.unshift({
    id: `notification-${randomUUID()}`,
    userId: params.userId,
    eventId: params.eventId ?? null,
    type: params.type,
    title: params.title,
    message: params.message,
    sentAt: new Date().toISOString(),
    readAt: null,
  });
}

async function listNotifications(userId: string) {
  const dbReady = await canUseDatabase();

  if (dbReady) {
    try {
      const dbNotifications = await prisma.notification.findMany({
        where: { userId },
        orderBy: { sentAt: 'desc' },
        take: 40,
      });

      return dbNotifications.map(toNotificationRecord);
    } catch {
      // Fallback to memory below.
    }
  }

  return notifications
    .filter((notification) => notification.userId === userId)
    .sort((a, b) => (a.sentAt < b.sentAt ? 1 : -1))
    .slice(0, 40);
}

async function markNotificationRead(userId: string, notificationId: string) {
  const dbReady = await canUseDatabase();

  if (dbReady) {
    try {
      const updated = await prisma.notification.updateMany({
        where: {
          id: notificationId,
          userId,
        },
        data: {
          readAt: new Date(),
        },
      });

      return updated.count > 0;
    } catch {
      // Fallback to memory below.
    }
  }

  const notification = notifications.find(
    (candidate) => candidate.id === notificationId && candidate.userId === userId,
  );

  if (!notification) {
    return false;
  }

  notification.readAt = new Date().toISOString();
  return true;
}

async function runReminderSweep(actor: AuthUser, scope: 'OWNED' | 'ALL') {
  const now = new Date();
  const horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  let generated = 0;
  const dbReady = await canUseDatabase();

  if (dbReady) {
    try {
      const filterByOwner = actor.role === 'FACULTY' || scope === 'OWNED';
      const dbEvents = await prisma.event.findMany({
        where: {
          status: 'PUBLISHED',
          startAt: {
            gte: now,
            lte: horizon,
          },
          ...(filterByOwner ? { organizerId: actor.id } : {}),
        },
        include: {
          registrations: {
            include: {
              user: {
                select: { name: true },
              },
            },
          },
        },
      });

      for (const event of dbEvents) {
        for (const registration of event.registrations) {
          const title = `Reminder: ${event.title}`;
          const existing = await prisma.notification.findFirst({
            where: {
              userId: registration.userId,
              eventId: event.id,
              type: 'REMINDER',
              title,
            },
          });

          if (existing) {
            continue;
          }

          await prisma.notification.create({
            data: {
              userId: registration.userId,
              eventId: event.id,
              type: 'REMINDER',
              title,
              message: `${event.title} starts at ${event.startAt.toISOString()} in ${event.location}.`,
            },
          });
          generated += 1;
        }
      }

      return generated;
    } catch {
      // Fallback to memory below.
    }
  }

  const candidateEvents = events.filter((event) => {
    const startMs = new Date(event.startAt).getTime();
    const inWindow = startMs >= now.getTime() && startMs <= horizon.getTime();
    const allowedByOwner = actor.role === 'ADMIN' && scope === 'ALL' ? true : event.organizerId === actor.id;

    return event.status === 'PUBLISHED' && inWindow && allowedByOwner;
  });

  for (const event of candidateEvents) {
    for (const registration of registrations.filter((item) => item.eventId === event.id)) {
      const title = `Reminder: ${event.title}`;
      const existing = notifications.find(
        (notification) =>
          notification.userId === registration.userId &&
          notification.eventId === event.id &&
          notification.type === 'REMINDER' &&
          notification.title === title,
      );

      if (existing) {
        continue;
      }

      notifications.unshift({
        id: `notification-${randomUUID()}`,
        userId: registration.userId,
        eventId: event.id,
        type: 'REMINDER',
        title,
        message: `${event.title} starts at ${event.startAt} in ${event.location}.`,
        sentAt: new Date().toISOString(),
        readAt: null,
      });
      generated += 1;
    }
  }

  return generated;
}

async function listPendingApprovals(actor: AuthUser) {
  const dbReady = await canUseDatabase();

  if (dbReady) {
    try {
      const dbPayments = await prisma.payment.findMany({
        where: {
          status: 'PENDING',
          paidAt: { not: null },
          event: actor.role === 'ADMIN' ? undefined : { organizerId: actor.id },
        },
        include: {
          user: { select: { id: true, name: true, email: true } },
          event: { select: { id: true, title: true } },
        },
        orderBy: { updatedAt: 'desc' },
      });

      return dbPayments.map((payment: {
        id: string;
        eventId: string;
        userId: string;
        amount: number;
        paidAt: Date | null;
        method: PaymentMethod;
        user: { name: string; email: string };
        event: { title: string };
      }) => ({
        paymentId: payment.id,
        eventId: payment.eventId,
        eventTitle: payment.event.title,
        userId: payment.userId,
        userName: payment.user.name,
        userEmail: payment.user.email,
        amount: payment.amount,
        paidAt: payment.paidAt?.toISOString() ?? new Date().toISOString(),
        method: payment.method,
      } satisfies PendingApprovalRecord));
    } catch {
      // Fallback to memory below.
    }
  }

  return payments
    .filter((payment) => payment.status === 'PENDING' && Boolean(payment.paidAt))
    .map((payment) => {
      const event = events.find((candidate) => candidate.id === payment.eventId);
      const student = mockUsers.find((candidate) => candidate.id === payment.userId);

      if (!event || !student) {
        return null;
      }

      if (actor.role !== 'ADMIN' && event.organizerId !== actor.id) {
        return null;
      }

      return {
        paymentId: payment.id,
        eventId: event.id,
        eventTitle: event.title,
        userId: student.id,
        userName: student.name,
        userEmail: student.email,
        amount: payment.amount,
        paidAt: payment.paidAt ?? new Date().toISOString(),
        method: payment.method,
      } satisfies PendingApprovalRecord;
    })
    .filter((item): item is PendingApprovalRecord => Boolean(item));
}

async function ensureDbBaseline() {
  if (dbBaselineSeeded) {
    return;
  }

  for (const user of mockUsers) {
    await prisma.user.upsert({
      where: { id: user.id },
      update: {
        name: user.name,
        email: user.email,
        role: user.role,
      },
      create: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  }

  const existingEvents = await prisma.event.count();

  if (existingEvents === 0) {
    await prisma.event.createMany({
      data: sampleEvents.map((event) => ({
        id: event.id,
        title: event.title,
        description: event.description,
        location: event.location,
        isPaid: event.isPaid,
        feeCents: event.feeCents,
        startAt: new Date(event.startAt),
        endAt: new Date(event.endAt),
        status: event.status,
        organizerId: event.organizerId,
        createdAt: new Date(event.createdAt),
      })),
    });
  }

  dbBaselineSeeded = true;
}

async function canUseDatabase() {
  if (!process.env.DATABASE_URL) {
    dbMode = 'disabled';
    return false;
  }

  if (dbMode === 'enabled') {
    return true;
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    await ensureDbBaseline();
    dbMode = 'enabled';
    return true;
  } catch {
    dbMode = 'disabled';
    return false;
  }
}

export function buildApp() {
  const app = Fastify({ logger: true });

  app.register(cors, {
    origin: true,
  });

  app.get('/health', async () => ({
    ok: true,
    service: 'eems-api',
  }));

  app.get('/api/meta', async () => ({
    ok: true,
    features: [
      'events',
      'registrations',
      'attendance',
      'certificates',
      'notifications',
    ],
    postgresConfigured: Boolean(process.env.DATABASE_URL),
  }));

  app.get('/api/db/status', async () => {
    if (!process.env.DATABASE_URL) {
      return {
        ok: true,
        configured: false,
        connected: false,
        message: 'DATABASE_URL is not configured',
      };
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      return {
        ok: true,
        configured: true,
        connected: true,
      };
    }

    return {
      ok: false,
      configured: true,
      connected: false,
      message: 'Unable to reach PostgreSQL; API is currently using local memory fallback',
    };
  });

  app.post('/api/auth/login', async (request, reply) => {
    const parsed = loginSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        message: 'Invalid login payload',
      });
    }

    const user = mockUsers.find(
      (candidate) =>
        candidate.email.toLowerCase() === parsed.data.email.toLowerCase() &&
        candidate.password === parsed.data.password,
    );

    if (!user) {
      return reply.status(401).send({
        ok: false,
        message: 'Invalid credentials',
      });
    }

    const { password, ...safeUser } = user;

    return {
      ok: true,
      user: safeUser,
      token: `local-session-${safeUser.id}`,
    };
  });

  app.get('/api/auth/me', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({
        ok: false,
        message: 'Missing session token',
      });
    }

    const { password, ...safeUser } = user;

    return {
      ok: true,
      user: safeUser,
    };
  });

  app.get('/api/notifications', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    return {
      ok: true,
      notifications: await listNotifications(user.id),
    };
  });

  app.post<{ Params: { notificationId: string } }>(
    '/api/notifications/:notificationId/read',
    async (request, reply) => {
      const user = getSessionUser(request);

      if (!user) {
        return reply.status(401).send({ ok: false, message: 'Missing session token' });
      }

      const updated = await markNotificationRead(user.id, request.params.notificationId);

      if (!updated) {
        return reply.status(404).send({ ok: false, message: 'Notification not found' });
      }

      return {
        ok: true,
      };
    },
  );

  app.post('/api/notifications/reminders/run', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
      return reply.status(403).send({ ok: false, message: 'Only faculty and administrators can run reminders' });
    }

    const parsed = reminderRunSchema.safeParse(request.body ?? {});

    if (!parsed.success) {
      return reply.status(400).send({ ok: false, message: 'Invalid reminder payload' });
    }

    const requestedScope = parsed.data.scope;
    const scope = user.role === 'ADMIN' ? requestedScope : 'OWNED';
    const generated = await runReminderSweep(user, scope);

    await createNotification({
      userId: user.id,
      type: 'SYSTEM',
      title: 'Reminder sweep completed',
      message: `Generated ${generated} reminder notification(s) for events in the next 24 hours.`,
    });

    return {
      ok: true,
      generated,
      scope,
    };
  });

  app.get('/api/payments/config', async () => ({
    ok: true,
    keyId: razorpayKeyId ?? null,
    provider: 'razorpay',
  }));

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/payment/initiate', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'STUDENT') {
      return reply.status(403).send({ ok: false, message: 'Only students can initiate payments' });
    }

    const dbReady = await canUseDatabase();
    const client = getRazorpayClient();

    if (!client || !razorpayKeyId || !razorpayKeySecret) {
      return reply.status(503).send({
        ok: false,
        message: 'Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in apps/api/.env.',
      });
    }

    if (dbReady) {
      try {
        const event = await prisma.event.findUnique({ where: { id: request.params.eventId } });

        if (!event) {
          return reply.status(404).send({ ok: false, message: 'Event not found' });
        }

        if (!event.isPaid || !event.feeCents) {
          return reply.status(400).send({ ok: false, message: 'This event does not require payment' });
        }

        const orderId = (
          await client.orders.create({
            amount: event.feeCents,
            currency: 'INR',
            receipt: `eems-${event.id}-${Date.now()}`,
            notes: { eventId: event.id, userId: user.id },
          })
        ).id;

        const payment = await prisma.payment.upsert({
          where: {
            userId_eventId: {
              userId: user.id,
              eventId: event.id,
            },
          },
          update: {
            amount: event.feeCents,
            status: 'PENDING',
            method: 'MOCK_UPI',
            razorpayOrderId: orderId,
            paidAt: null,
            approvedAt: null,
            approvedBy: null,
          },
          create: {
            userId: user.id,
            eventId: event.id,
            amount: event.feeCents,
            status: 'PENDING',
            method: 'MOCK_UPI',
            razorpayOrderId: orderId,
          },
        });

        return {
          ok: true,
          paymentId: payment.id,
          orderId,
          amount: payment.amount,
          currency: 'INR',
          keyId: razorpayKeyId ?? 'rzp_test_mock_key',
        };
      } catch (error) {
        app.log.warn({ error }, 'Database write failed, using memory fallback for payment initiation');
      }
    }

    const event = events.find((candidate) => candidate.id === request.params.eventId);

    if (!event) {
      return reply.status(404).send({ ok: false, message: 'Event not found' });
    }

    if (!event.isPaid || !event.feeCents) {
      return reply.status(400).send({ ok: false, message: 'This event does not require payment' });
    }

    const orderId = (
      await client.orders.create({
        amount: event.feeCents,
        currency: 'INR',
        receipt: `eems-${event.id}-${Date.now()}`,
        notes: { eventId: event.id, userId: user.id },
      })
    ).id;
    const existing = payments.find((item) => item.userId === user.id && item.eventId === event.id);

    if (existing) {
      existing.amount = event.feeCents;
      existing.status = 'PENDING';
      existing.razorpayOrderId = orderId;
      existing.paidAt = null;
      existing.approvedAt = null;
      existing.approvedBy = null;
      existing.razorpayPaymentId = null;
      existing.razorpaySignature = null;

      return {
        ok: true,
        paymentId: existing.id,
        orderId,
        amount: existing.amount,
        currency: 'INR',
        keyId: razorpayKeyId ?? 'rzp_test_mock_key',
      };
    }

    const payment: PaymentRecord = {
      id: `payment-${randomUUID()}`,
      userId: user.id,
      eventId: event.id,
      amount: event.feeCents,
      status: 'PENDING',
      method: 'MOCK_UPI',
      razorpayOrderId: orderId,
      razorpayPaymentId: null,
      razorpaySignature: null,
      paidAt: null,
      approvedBy: null,
      approvedAt: null,
      createdAt: new Date().toISOString(),
    };

    payments.unshift(payment);

    return {
      ok: true,
      paymentId: payment.id,
      orderId,
      amount: payment.amount,
      currency: 'INR',
      keyId: razorpayKeyId ?? 'rzp_test_mock_key',
    };
  });

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/payment/verify', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'STUDENT') {
      return reply.status(403).send({ ok: false, message: 'Only students can verify payments' });
    }

    const parsed = paymentVerifySchema.safeParse(request.body ?? {});

    if (!parsed.success) {
      return reply.status(400).send({ ok: false, message: 'Invalid payment verification payload' });
    }

    const isMockOrder = parsed.data.razorpayOrderId.startsWith('order_mock_');
    const signatureValid = isMockOrder
      ? true
      : verifyRazorpaySignature(parsed.data.razorpayOrderId, parsed.data.razorpayPaymentId, parsed.data.razorpaySignature);

    if (!signatureValid) {
      return reply.status(400).send({ ok: false, message: 'Invalid Razorpay signature' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const payment = await prisma.payment.findUnique({
          where: { id: parsed.data.paymentId },
          include: {
            event: { select: { id: true, title: true, organizerId: true } },
          },
        });

        if (!payment || payment.userId !== user.id || payment.eventId !== request.params.eventId) {
          return reply.status(404).send({ ok: false, message: 'Payment not found' });
        }

        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            status: 'PENDING',
            method: parsed.data.method,
            razorpayOrderId: parsed.data.razorpayOrderId,
            razorpayPaymentId: parsed.data.razorpayPaymentId,
            razorpaySignature: parsed.data.razorpaySignature,
            paidAt: new Date(),
          },
        });

        await createNotification({
          userId: payment.event.organizerId,
          eventId: payment.event.id,
          type: 'ANNOUNCEMENT',
          title: 'Payment awaiting approval',
          message: `${user.name} has paid for ${payment.event.title}. Approve to finalize registration.`,
        });

        return {
          ok: true,
          status: 'PENDING_APPROVAL',
          message: 'Payment verified. Waiting for faculty approval.',
        };
      } catch (error) {
        app.log.warn({ error }, 'Database write failed, using memory fallback for payment verification');
      }
    }

    const payment = payments.find((item) => item.id === parsed.data.paymentId);
    const event = events.find((item) => item.id === request.params.eventId);

    if (!payment || payment.userId !== user.id || !event) {
      return reply.status(404).send({ ok: false, message: 'Payment not found' });
    }

    payment.status = 'PENDING';
    payment.method = parsed.data.method;
    payment.razorpayOrderId = parsed.data.razorpayOrderId;
    payment.razorpayPaymentId = parsed.data.razorpayPaymentId;
    payment.razorpaySignature = parsed.data.razorpaySignature;
    payment.paidAt = new Date().toISOString();

    await createNotification({
      userId: event.organizerId,
      eventId: event.id,
      type: 'ANNOUNCEMENT',
      title: 'Payment awaiting approval',
      message: `${user.name} has paid for ${event.title}. Approve to finalize registration.`,
    });

    return {
      ok: true,
      status: 'PENDING_APPROVAL',
      message: 'Payment verified. Waiting for faculty approval.',
    };
  });

  app.get('/api/payments/pending-approvals', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
      return reply.status(403).send({ ok: false, message: 'Only faculty and administrators can view approvals' });
    }

    return {
      ok: true,
      approvals: await listPendingApprovals(user),
    };
  });

  app.post<{ Params: { paymentId: string } }>('/api/payments/:paymentId/confirm', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
      return reply.status(403).send({ ok: false, message: 'Only faculty and administrators can confirm payments' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const payment = await prisma.payment.findUnique({
          where: { id: request.params.paymentId },
          include: {
            event: { select: { id: true, title: true, organizerId: true } },
            user: { select: { id: true, name: true, email: true } },
          },
        });

        if (!payment || !payment.paidAt || payment.status !== 'PENDING') {
          return reply.status(404).send({ ok: false, message: 'Pending payment not found' });
        }

        if (user.role === 'FACULTY' && payment.event.organizerId !== user.id) {
          return reply.status(403).send({ ok: false, message: 'Faculty can only approve payments for their events' });
        }

        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            status: 'SUCCESS',
            approvedBy: user.id,
            approvedAt: new Date(),
          },
        });

        const existing = await prisma.registration.findUnique({
          where: {
            userId_eventId: {
              userId: payment.userId,
              eventId: payment.eventId,
            },
          },
          include: {
            user: { select: { name: true, email: true } },
            attendance: { select: { checkInAt: true } },
            certificate: { select: { certificateUrl: true } },
          },
        });

        const registration =
          existing ??
          (await prisma.registration.create({
            data: {
              userId: payment.userId,
              eventId: payment.eventId,
              status: 'REGISTERED',
            },
            include: {
              user: { select: { name: true, email: true } },
              attendance: { select: { checkInAt: true } },
              certificate: { select: { certificateUrl: true } },
            },
          }));

        await createNotification({
          userId: payment.userId,
          eventId: payment.eventId,
          type: 'SYSTEM',
          title: 'Registration approved',
          message: `Faculty has confirmed your payment for ${payment.event.title}. Registration is now active.`,
        });

        return {
          ok: true,
          registration: toRegistrationRecord(registration),
        };
      } catch (error) {
        app.log.warn({ error }, 'Database write failed, using memory fallback for payment approval');
      }
    }

    const payment = payments.find((item) => item.id === request.params.paymentId);
    const event = payment ? events.find((item) => item.id === payment.eventId) : null;
    const student = payment ? mockUsers.find((item) => item.id === payment.userId) : null;

    if (!payment || !event || !student || !payment.paidAt || payment.status !== 'PENDING') {
      return reply.status(404).send({ ok: false, message: 'Pending payment not found' });
    }

    if (user.role === 'FACULTY' && event.organizerId !== user.id) {
      return reply.status(403).send({ ok: false, message: 'Faculty can only approve payments for their events' });
    }

    payment.status = 'SUCCESS';
    payment.approvedBy = user.id;
    payment.approvedAt = new Date().toISOString();

    const existingRegistration = registrations.find(
      (registration) => registration.userId === payment.userId && registration.eventId === payment.eventId,
    );

    const registration =
      existingRegistration ??
      (() => {
        const created: RegistrationRecord = {
          id: `registration-${randomUUID()}`,
          eventId: event.id,
          userId: student.id,
          userName: student.name,
          userEmail: student.email,
          status: 'REGISTERED',
          registeredAt: new Date().toISOString(),
          attendedAt: null,
          certificateUrl: null,
        };
        registrations.unshift(created);
        return created;
      })();

    await createNotification({
      userId: payment.userId,
      eventId: payment.eventId,
      type: 'SYSTEM',
      title: 'Registration approved',
      message: `Faculty has confirmed your payment for ${event.title}. Registration is now active.`,
    });

    return {
      ok: true,
      registration,
    };
  });

  app.get('/api/events', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const [dbEvents, dbRegistrations, eventsCreated, certificatesIssued] = await Promise.all([
          prisma.event.findMany({
            include: {
              organizer: { select: { name: true } },
              registrations: {
                select: {
                  attendance: { select: { id: true } },
                },
              },
            },
            orderBy: { createdAt: 'desc' },
          }),
          prisma.registration.findMany({
            where: { userId: user.id },
            include: {
              user: { select: { name: true, email: true } },
              attendance: { select: { checkInAt: true } },
              certificate: { select: { certificateUrl: true } },
            },
            orderBy: { registeredAt: 'desc' },
          }),
          prisma.event.count({ where: { organizerId: user.id } }),
          prisma.certificate.count({ where: { registration: { userId: user.id } } }),
        ]);

        const myRegistrations = dbRegistrations.map(toRegistrationRecord);
        const attendedCount = myRegistrations.filter(
          (registration: RegistrationRecord) => Boolean(registration.attendedAt),
        ).length;

        return {
          ok: true,
          events: dbEvents.map(toEventRecord),
          myRegistrations,
          summary: {
            eventsCreated,
            registrations: myRegistrations.length,
            attendanceRate:
              myRegistrations.length === 0 ? 0 : Math.round((attendedCount / myRegistrations.length) * 100),
            certificatesIssued,
          },
        };
      } catch (error) {
        app.log.warn({ error }, 'Database read failed, using memory fallback for /api/events');
      }
    }

    const eventList = events.map((event) => buildEventSummary(event));
    const myRegistrations = registrations.filter((registration) => registration.userId === user.id);

    return {
      ok: true,
      events: eventList,
      myRegistrations,
      summary: buildDashboardSummary(user.id),
    };
  });

  app.get<{ Params: { eventId: string } }>('/api/events/:eventId/registrations', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const event = await prisma.event.findUnique({
          where: { id: request.params.eventId },
        });

        if (!event) {
          return reply.status(404).send({ ok: false, message: 'Event not found' });
        }

        if (user.role !== 'ADMIN' && event.organizerId !== user.id) {
          return reply.status(403).send({ ok: false, message: 'You can only inspect your own events' });
        }

        const dbRegistrations = await prisma.registration.findMany({
          where: { eventId: event.id },
          include: {
            user: { select: { name: true, email: true } },
            attendance: { select: { checkInAt: true } },
            certificate: { select: { certificateUrl: true } },
          },
          orderBy: { registeredAt: 'desc' },
        });

        return {
          ok: true,
          registrations: dbRegistrations.map(toRegistrationRecord),
        };
      } catch (error) {
        app.log.warn({ error }, 'Database read failed, using memory fallback for event registrations');
      }
    }

    const event = events.find((candidate) => candidate.id === request.params.eventId);

    if (!event) {
      return reply.status(404).send({ ok: false, message: 'Event not found' });
    }

    if (user.role !== 'ADMIN' && event.organizerId !== user.id) {
      return reply.status(403).send({ ok: false, message: 'You can only inspect your own events' });
    }

    return {
      ok: true,
      registrations: registrations.filter((registration) => registration.eventId === event.id),
    };
  });

  app.post('/api/events', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
      return reply.status(403).send({ ok: false, message: 'Only faculty and administrators can create events' });
    }

    const parsed = eventCreateSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.status(400).send({ ok: false, message: 'Invalid event payload' });
    }

    if (parsed.data.isPaid && (!parsed.data.feeCents || parsed.data.feeCents <= 0)) {
      return reply.status(400).send({ ok: false, message: 'Paid events must define a positive feeCents value' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const created = await prisma.event.create({
          data: {
            title: parsed.data.title,
            description: parsed.data.description,
            location: parsed.data.location,
            isPaid: parsed.data.isPaid,
            feeCents: parsed.data.isPaid ? (parsed.data.feeCents ?? 0) : null,
            startAt: new Date(parsed.data.startAt),
            endAt: new Date(parsed.data.endAt),
            status: 'PUBLISHED',
            organizerId: user.id,
          },
          include: {
            organizer: { select: { name: true } },
            registrations: {
              select: {
                attendance: { select: { id: true } },
              },
            },
          },
        });

        return {
          ok: true,
          event: toEventRecord(created),
        };
      } catch (error) {
        app.log.warn({ error }, 'Database write failed, using memory fallback for event creation');
      }
    }

    const newEvent: EventRecord = {
      id: `event-${randomUUID()}`,
      title: parsed.data.title,
      description: parsed.data.description,
      location: parsed.data.location,
      isPaid: parsed.data.isPaid,
      feeCents: parsed.data.isPaid ? (parsed.data.feeCents ?? 0) : null,
      startAt: parsed.data.startAt,
      endAt: parsed.data.endAt,
      status: 'PUBLISHED',
      organizerId: user.id,
      organizerName: user.name,
      createdAt: new Date().toISOString(),
    };

    events.unshift(newEvent);

    return {
      ok: true,
      event: buildEventSummary(newEvent),
    };
  });

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/register', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'STUDENT') {
      return reply.status(403).send({ ok: false, message: 'Only students can register for events' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const event = await prisma.event.findUnique({ where: { id: request.params.eventId } });

        if (!event) {
          return reply.status(404).send({ ok: false, message: 'Event not found' });
        }

        if (event.isPaid) {
          return reply.status(402).send({ ok: false, message: 'Payment required for this event' });
        }

        const existingRegistration = await prisma.registration.findUnique({
          where: {
            userId_eventId: {
              userId: user.id,
              eventId: event.id,
            },
          },
          include: {
            user: { select: { name: true, email: true } },
            attendance: { select: { checkInAt: true } },
            certificate: { select: { certificateUrl: true } },
          },
        });

        if (existingRegistration) {
          return {
            ok: true,
            registration: toRegistrationRecord(existingRegistration),
          };
        }

        const createdRegistration = await prisma.registration.create({
          data: {
            userId: user.id,
            eventId: event.id,
            status: 'REGISTERED',
          },
          include: {
            user: { select: { name: true, email: true } },
            attendance: { select: { checkInAt: true } },
            certificate: { select: { certificateUrl: true } },
          },
        });

        await createNotification({
          userId: user.id,
          eventId: event.id,
          type: 'SYSTEM',
          title: 'Registration confirmed',
          message: `You are successfully registered for ${event.title}.`,
        });

        return {
          ok: true,
          registration: toRegistrationRecord(createdRegistration),
        };
      } catch (error) {
        app.log.warn({ error }, 'Database write failed, using memory fallback for event registration');
      }
    }

    const event = events.find((candidate) => candidate.id === request.params.eventId);

    if (!event) {
      return reply.status(404).send({ ok: false, message: 'Event not found' });
    }

    if (event.isPaid) {
      return reply.status(402).send({ ok: false, message: 'Payment required for this event' });
    }

    const existingRegistration = registrations.find(
      (registration) => registration.eventId === event.id && registration.userId === user.id,
    );

    if (existingRegistration) {
      return {
        ok: true,
        registration: existingRegistration,
      };
    }

    const registration: RegistrationRecord = {
      id: `registration-${randomUUID()}`,
      eventId: event.id,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      status: 'REGISTERED',
      registeredAt: new Date().toISOString(),
      attendedAt: null,
      certificateUrl: null,
    };

    registrations.unshift(registration);

    await createNotification({
      userId: user.id,
      eventId: event.id,
      type: 'SYSTEM',
      title: 'Registration confirmed',
      message: `You are successfully registered for ${event.title}.`,
    });

    return {
      ok: true,
      registration,
    };
  });

  app.post<{ Params: { eventId: string } }>('/api/events/:eventId/pay', async (request, reply) => {
    return reply.status(410).send({
      ok: false,
      message: 'Deprecated endpoint. Use /api/events/:eventId/payment/initiate and /payment/verify flow.',
    });
  });

  app.post<{ Params: { registrationId: string } }>('/api/registrations/:registrationId/check-in', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'FACULTY' && user.role !== 'ADMIN') {
      return reply.status(403).send({ ok: false, message: 'Only faculty and administrators can check in attendees' });
    }

    const parsed = registrationCheckInSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.status(400).send({ ok: false, message: 'Invalid check-in payload' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const registration = await prisma.registration.findUnique({
          where: { id: request.params.registrationId },
          include: {
            event: { select: { organizerId: true } },
            user: { select: { name: true, email: true } },
            attendance: { select: { checkInAt: true } },
            certificate: { select: { certificateUrl: true } },
          },
        });

        if (!registration) {
          return reply.status(404).send({ ok: false, message: 'Registration not found' });
        }

        if (user.role === 'FACULTY' && registration.event.organizerId !== user.id) {
          return reply.status(403).send({ ok: false, message: 'Faculty can only check in their own event attendees' });
        }

        if (!registration.attendance) {
          await prisma.attendance.create({
            data: {
              registrationId: registration.id,
              method: 'MANUAL',
            },
          });
        }

        if (!registration.certificate) {
          await prisma.certificate.create({
            data: {
              registrationId: registration.id,
              certificateUrl: `/certificates/${registration.id}.pdf`,
            },
          });
        }

        const updated = await prisma.registration.findUnique({
          where: { id: registration.id },
          include: {
            user: { select: { name: true, email: true } },
            attendance: { select: { checkInAt: true } },
            certificate: { select: { certificateUrl: true } },
          },
        });

        if (!updated) {
          return reply.status(404).send({ ok: false, message: 'Registration not found after update' });
        }

        await createNotification({
          userId: updated.userId,
          eventId: updated.eventId,
          type: 'CERTIFICATE',
          title: 'Certificate ready',
          message: `Your certificate for event ${updated.eventId} is now available.`,
        });

        return {
          ok: true,
          registration: toRegistrationRecord(updated),
        };
      } catch (error) {
        app.log.warn({ error }, 'Database write failed, using memory fallback for attendance check-in');
      }
    }

    const registration = registrations.find((candidate) => candidate.id === parsed.data.registrationId);

    if (!registration) {
      return reply.status(404).send({ ok: false, message: 'Registration not found' });
    }

    registration.attendedAt = new Date().toISOString();
    registration.certificateUrl = `/certificates/${registration.id}.pdf`;

    await createNotification({
      userId: registration.userId,
      eventId: registration.eventId,
      type: 'CERTIFICATE',
      title: 'Certificate ready',
      message: `Your certificate for event ${registration.eventId} is now available.`,
    });

    return {
      ok: true,
      registration,
    };
  });

  app.get('/api/admin/summary', async (request, reply) => {
    const user = getSessionUser(request);

    if (!user) {
      return reply.status(401).send({ ok: false, message: 'Missing session token' });
    }

    if (user.role !== 'ADMIN') {
      return reply.status(403).send({ ok: false, message: 'Only administrators can access analytics' });
    }

    const dbReady = await canUseDatabase();

    if (dbReady) {
      try {
        const [eventsCount, registrationsCount, attendanceCount, certificatesCount, upcomingEvents, paidRegistrations, successfulPayments] = await Promise.all([
          prisma.event.count(),
          prisma.registration.count(),
          prisma.attendance.count(),
          prisma.certificate.count(),
          prisma.event.count({ where: { status: 'PUBLISHED' } }),
          prisma.payment.count({ where: { status: 'SUCCESS' } }),
          prisma.payment.findMany({ where: { status: 'SUCCESS' }, select: { amount: true } }),
        ]);

        return {
          ok: true,
          summary: {
            events: eventsCount,
            registrations: registrationsCount,
            attendanceRate:
              registrationsCount === 0 ? 0 : Math.round((attendanceCount / registrationsCount) * 100),
            certificatesIssued: certificatesCount,
            upcomingEvents,
            paidRegistrations,
            revenueCents: successfulPayments.reduce(
              (sum: number, payment: { amount: number }) => sum + payment.amount,
              0,
            ),
          },
        };
      } catch (error) {
        app.log.warn({ error }, 'Database analytics failed, using memory fallback for admin summary');
      }
    }

    return {
      ok: true,
      summary: buildAdminSummary(),
    };
  });

  const reminderIntervalMs = Number(process.env.REMINDER_INTERVAL_MS ?? 60_000);
  setInterval(() => {
    void runReminderSweep(mockUsers[2], 'ALL').catch((error: unknown) => {
      app.log.warn({ error }, 'Background reminder sweep failed');
    });
  }, reminderIntervalMs);

  return app;
}
