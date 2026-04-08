import { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';

export type Role = 'STUDENT' | 'FACULTY' | 'ADMIN';

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

type AuthContextValue = {
  user: AuthUser | null;
  token: string | null;
  isReady: boolean;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  signOut: () => void;
};

const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://127.0.0.1:3001';
const authTokenKey = 'eems-session-token';
const authUserKey = 'eems-session-user';
const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function roleToPath(role: Role) {
  switch (role) {
    case 'STUDENT':
      return '/student';
    case 'FACULTY':
      return '/faculty';
    case 'ADMIN':
      return '/admin';
  }
}

export function roleLabel(role: Role) {
  switch (role) {
    case 'STUDENT':
      return 'Student';
    case 'FACULTY':
      return 'Faculty';
    case 'ADMIN':
      return 'Administrator';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    const storedToken = window.localStorage.getItem(authTokenKey);
    const storedUser = window.localStorage.getItem(authUserKey);

    if (!storedToken || !storedUser) {
      setIsReady(true);
      return;
    }

    const hydrateSession = async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/api/auth/me`, {
          headers: {
            Authorization: `Bearer ${storedToken}`,
          },
        });

        if (!response.ok) {
          throw new Error('Session expired');
        }

        const payload = (await response.json()) as { user: AuthUser };
        setUser(payload.user);
        setToken(storedToken);
      } catch {
        window.localStorage.removeItem(authTokenKey);
        window.localStorage.removeItem(authUserKey);
      } finally {
        setIsReady(true);
      }
    };

    void hydrateSession();
  }, []);

  const signIn = async (email: string, password: string) => {
    const response = await fetch(`${apiBaseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    const payload = await response.json();

    if (!response.ok) {
      return {
        ok: false,
        message: payload.message ?? 'Unable to sign in',
      };
    }

    window.localStorage.setItem(authTokenKey, payload.token);
    window.localStorage.setItem(authUserKey, JSON.stringify(payload.user));
    setUser(payload.user);
    setToken(payload.token);

    return { ok: true };
  };

  const signOut = () => {
    window.localStorage.removeItem(authTokenKey);
    window.localStorage.removeItem(authUserKey);
    setUser(null);
    setToken(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, isReady, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const value = useContext(AuthContext);

  if (!value) {
    throw new Error('useAuth must be used within AuthProvider');
  }

  return value;
}

export function RequireRole({
  role,
  children,
}: {
  role: Role;
  children: React.ReactNode;
}) {
  const { user, isReady } = useAuth();
  const location = useLocation();

  if (!isReady) {
    return (
      <section className="shell-page">
        <p className="eyebrow">Loading session</p>
        <h1>Checking access...</h1>
        <p className="lead">Validating the local sign-in state before opening the dashboard.</p>
      </section>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (user.role !== role) {
    return <Navigate to={roleToPath(user.role)} replace />;
  }

  return <>{children}</>;
}

export function LoginPage() {
  const { user, signIn } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('student@eems.local');
  const [password, setPassword] = useState('Student123!');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (user) {
    return <Navigate to={roleToPath(user.role)} replace />;
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage('');

    try {
      const result = await signIn(email, password);

      if (!result.ok) {
        setMessage(result.message ?? 'Unable to sign in');
        return;
      }

      const signedInUser = window.localStorage.getItem(authUserKey);
      if (signedInUser) {
        const parsedUser = JSON.parse(signedInUser) as AuthUser;
        navigate(roleToPath(parsedUser.role), { replace: true });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="auth-panel">
      <div className="auth-copy">
        <p className="eyebrow">Local sign-in</p>
        <h1>Access the correct dashboard by role.</h1>
        <p className="lead">
          This local login is temporary scaffolding so the dashboards can be exercised now and replaced
          later with a real identity provider.
        </p>
        <div className="sample-credentials">
          <h2>Sample accounts</h2>
          <ul>
            <li>student@eems.local / Student123!</li>
            <li>faculty@eems.local / Faculty123!</li>
            <li>admin@eems.local / Admin123!</li>
          </ul>
        </div>
      </div>

      <form className="auth-form" onSubmit={handleSubmit}>
        <label>
          Email
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" />
        </label>
        <label>
          Password
          <input
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            type="password"
          />
        </label>
        {message ? <p className="form-message">{message}</p> : null}
        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </section>
  );
}
