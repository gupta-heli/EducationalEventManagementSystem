# EEMS: Campus Event Management System

EEMS is a comprehensive platform designed to streamline event creation, registration, attendance tracking, and certificate issuance for educational institutions. It features a robust role-based access control system for Students, Faculty, and Administrators.

## 🚀 Tech Stack

- **Frontend:** React 18, Vite, TypeScript, React Router 6
- **Backend:** Fastify, TypeScript, Zod
- **Database:** PostgreSQL (with Prisma ORM)
- **Payments:** Razorpay Integration
- **Architecture:** Monorepo with NPM Workspaces

## ✨ Key Features

### 🎓 For Students
- **Event Discovery:** Browse upcoming seminars, workshops, and fests.
- **Seamless Registration:** One-click registration for free events.
- **Secure Payments:** Integrated Razorpay checkout for paid events.
- **Attendance Tracking:** View check-in status for registered events.
- **Automated Certificates:** Download certificates instantly after attendance is recorded.
- **Notifications:** Receive reminders and updates about registered events.

### 👩‍🏫 For Faculty
- **Event Management:** Create, publish, and manage event schedules.
- **Registration Rosters:** Monitor student sign-ups in real-time.
- **Payment Approval:** Verify and approve paid registrations.
- **Attendance Check-in:** Simple interface to record student participation.
- **Automated Reminders:** Trigger reminder notifications to all registered students.

### 🔑 For Administrators
- **Campus Analytics:** High-level overview of event performance and registration trends.
- **Revenue Tracking:** Monitor income from paid events and workshops.
- **Global Monitoring:** Track attendance rates and certificate issuance across the campus.
- **System Maintenance:** Run campus-wide reminder sweeps.

## 🏗️ Project Structure

```text
EEMS/
├── apps/
│   ├── api/          # Fastify backend service
│   │   ├── prisma/   # Database schema and migrations
│   │   └── src/      # API logic and routes
│   └── web/          # React frontend application
│       └── src/      # UI components and state management
├── package.json      # Root workspace configuration
└── tsconfig.base.json
```

## 🛠️ Local Setup

### Prerequisites
- Node.js 20 or higher
- PostgreSQL 14+ (locally or via Docker)
- Razorpay Account (for API keys)

### 1. Clone & Install
```bash
git clone https://github.com/gupta-heli/EducationalEventManagementSystem.git
cd EEMS
npm install
```

### 2. Environment Configuration

**Backend (`apps/api/.env`):**
```env
DATABASE_URL="postgresql://user:password@localhost:5432/eems_db"
RAZORPAY_KEY_ID="your_key_id"
RAZORPAY_KEY_SECRET="your_key_secret"
PORT=3001
```

**Frontend (`apps/web/.env`):**
*(Optional: only if running API on a non-default port)*
```env
VITE_API_URL="http://localhost:3001"
```

### 3. Database Initialization
```bash
# Generate Prisma Client
npm run db:generate

# Run Migrations
npm run db:migrate
```

### 4. Running the App
```bash
# Start both Frontend & Backend concurrently
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`

## 👤 Demo Accounts

| Role | Email | Password |
| :--- | :--- | :--- |
| **Student** | `student@eems.local` | `Student123!` |
| **Faculty** | `faculty@eems.local` | `Faculty123!` |
| **Admin** | `admin@eems.local` | `Admin123!` |

## 🛡️ Database Fallback
For development flexibility, the API includes a **graceful local memory fallback**. If PostgreSQL is unreachable at startup, the system will automatically switch to in-memory storage so you can continue testing UI flows without a running database.

---
Built with ❤️ for Campus Communities.
