import { useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from './auth';
import {
  getPaymentConfig,
  initiatePayment,
  loadEvents,
  verifyPayment,
  type EventSummary,
} from './eventsApi';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

function formatCurrency(cents: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

function loadRazorpayScript() {
  return new Promise<boolean>((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const existing = document.querySelector('script[data-razorpay="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpay = 'true';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function StudentPaymentPage() {
  const { token, user } = useAuth();
  const { eventId } = useParams();
  const navigate = useNavigate();

  const [events, setEvents] = useState<EventSummary[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const event = useMemo(
    () => events.find((candidate) => candidate.id === eventId),
    [events, eventId],
  );

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;

    const run = async () => {
      setLoading(true);
      try {
        const payload = await loadEvents(token);

        if (!active) {
          return;
        }

        setEvents(payload.events);
      } catch (error) {
        if (active) {
          setStatus(error instanceof Error ? error.message : 'Unable to load event');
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

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!eventId) {
    return <Navigate to="/student" replace />;
  }

  const handlePay = async () => {
    if (!token || !event) {
      return;
    }

    setSubmitting(true);
    setStatus('');

    try {
      const [config, initiated] = await Promise.all([
        getPaymentConfig(),
        initiatePayment(token, event.id),
      ]);

      const isMockOrder = initiated.orderId.startsWith('order_mock_');
      const scriptLoaded = await loadRazorpayScript();

      if (isMockOrder || !scriptLoaded || !window.Razorpay || !config.keyId) {
        await verifyPayment(token, event.id, {
          paymentId: initiated.paymentId,
          razorpayOrderId: initiated.orderId,
          razorpayPaymentId: `pay_mock_${Date.now()}`,
          razorpaySignature: 'mock_signature',
          method: 'MOCK_UPI',
        });
        setStatus('Payment submitted. Waiting for faculty approval before registration is activated.');
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const RazorpayCtor = window.Razorpay;

        if (!RazorpayCtor) {
          reject(new Error('Razorpay SDK did not load'));
          return;
        }

        const razorpay = new RazorpayCtor({
          key: initiated.keyId,
          amount: initiated.amount,
          currency: initiated.currency,
          name: 'EEMS',
          description: event.title,
          order_id: initiated.orderId,
          prefill: {
            name: user.name,
            email: user.email,
          },
          handler: async (response: {
            razorpay_payment_id: string;
            razorpay_order_id: string;
            razorpay_signature: string;
          }) => {
            try {
              await verifyPayment(token, event.id, {
                paymentId: initiated.paymentId,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
                method: 'MOCK_UPI',
              });
              resolve();
            } catch (error) {
              reject(error);
            }
          },
          modal: {
            ondismiss: () => reject(new Error('Payment popup closed before completion')),
          },
        });

        razorpay.open();
      });

      setStatus('Payment submitted. Waiting for faculty approval before registration is activated.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Unable to complete payment');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <section className="panel-card payment-page">
        <h2>Loading payment page...</h2>
      </section>
    );
  }

  if (!event || !event.isPaid) {
    return (
      <section className="panel-card payment-page">
        <h2>Paid event not found</h2>
        <p className="muted-note">This event is missing or does not require payment.</p>
        <NavLink className="back-link" to="/student">
          Back to student dashboard
        </NavLink>
      </section>
    );
  }

  return (
    <section className="panel-card payment-page">
      <p className="eyebrow">Secure payment</p>
      <h1>{event.title}</h1>
      <p className="lead">{event.description}</p>
      <div className="payment-meta">
        <span>{event.location}</span>
        <span>{new Date(event.startAt).toLocaleString()}</span>
        <strong>{formatCurrency(event.feeCents ?? 0)}</strong>
      </div>
      <p className="muted-note">
        After payment, faculty approval is required. Registration becomes active only after approval.
      </p>
      {status ? <p className="form-message success-message">{status}</p> : null}
      <div className="inline-actions">
        <button type="button" onClick={handlePay} disabled={submitting}>
          {submitting ? 'Processing payment...' : `Pay ${formatCurrency(event.feeCents ?? 0)} with Razorpay`}
        </button>
        <button type="button" onClick={() => navigate('/student')}>
          Back
        </button>
      </div>
    </section>
  );
}
