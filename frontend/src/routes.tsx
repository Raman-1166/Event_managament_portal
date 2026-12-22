import { Navigate, type RouteObject } from 'react-router';
import { PublicOnlyRoute, RequireAdmin, RequireAuth } from './auth/RouteGuards';
import { AppLayout } from './components/AppLayout';
import { EventDetailPage } from './pages/EventDetailPage';
import { EventsPage } from './pages/EventsPage';
import { LoginPage } from './pages/LoginPage';
import { MyBookingsPage } from './pages/MyBookingsPage';
import { AdminEventCreatePage, AdminEventEditPage } from './pages/admin/AdminEventFormPage';
import { AdminEventPage } from './pages/admin/AdminEventPage';
import { AdminEventsPage } from './pages/admin/AdminEventsPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { RouteErrorPage } from './pages/RouteErrorPage';
import { RegisterPage } from './pages/RegisterPage';

/** Shared by the browser router (main.tsx) and the memory router in tests (src/test/render.tsx). */
export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        element: <PublicOnlyRoute />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
        ],
      },
      {
        // The backend requires a token for every event and booking endpoint.
        element: <RequireAuth />,
        children: [
          { index: true, element: <EventsPage /> },
          { path: 'events/:id', element: <EventDetailPage /> },
          { path: 'bookings', element: <MyBookingsPage /> },
          {
            // Hides the admin screens from other roles; the backend checks the role on every call.
            element: <RequireAdmin />,
            children: [
              { path: 'admin', element: <AdminEventsPage /> },
              { path: 'admin/events', element: <Navigate to="/admin" replace /> },
              { path: 'admin/events/new', element: <AdminEventCreatePage /> },
              { path: 'admin/events/:id', element: <AdminEventPage /> },
              { path: 'admin/events/:id/edit', element: <AdminEventEditPage /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
