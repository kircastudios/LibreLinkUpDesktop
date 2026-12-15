import { lazy, Suspense, type ReactElement } from "react"
import { createMemoryRouter, Navigate } from "react-router-dom"
import LandingPage from "@/pages/landing"
import DashboardPage from "@/pages/dashboard"
import { LoadingScreen } from "@/components/ui/loading"
import { useAuthStore } from "@/stores/auth"

// Lazy-load non-overlay routes so the always-open floating Dashboard window
// never parses or retains Settings, Clinical Report, Cloudflare Wizard, or Form schemas in RAM.
const LoginPage = lazy(
  () => import(/* webpackChunkName: "route-login" */ "@/pages/login"),
)
const OnboardingPage = lazy(
  () => import(/* webpackChunkName: "route-onboarding" */ "@/pages/onboarding"),
)
const SettingsGeneralPage = lazy(
  () =>
    import(
      /* webpackChunkName: "route-settings-general" */ "@/pages/settings/general"
    ),
)
const SettingsAccountPage = lazy(
  () =>
    import(
      /* webpackChunkName: "route-settings-account" */ "@/pages/settings/account"
    ),
)
const SettingsAlertPage = lazy(
  () =>
    import(
      /* webpackChunkName: "route-settings-alert" */ "@/pages/settings/alert"
    ),
)
const SettingsReportPage = lazy(
  () =>
    import(
      /* webpackChunkName: "route-settings-report" */ "@/pages/settings/report"
    ),
)
const SettingsCloudPage = lazy(
  () =>
    import(
      /* webpackChunkName: "route-settings-cloud" */ "@/pages/settings/cloud"
    ),
)

function withSuspense(node: ReactElement) {
  return <Suspense fallback={<LoadingScreen />}>{node}</Suspense>
}

function RequireAuth({ children }: { children: ReactElement }) {
  const token = useAuthStore((state) => state.token)
  return token ? children : <Navigate to="/login" replace />
}

function PublicOnly({ children }: { children: ReactElement }) {
  const token = useAuthStore((state) => state.token)
  return token ? <Navigate to="/dashboard" replace /> : children
}

export const router = createMemoryRouter([
  { path: "/", element: <LandingPage /> },
  {
    path: "/login",
    element: <PublicOnly>{withSuspense(<LoginPage />)}</PublicOnly>,
  },
  { path: "/onboarding", element: withSuspense(<OnboardingPage />) },
  {
    path: "/dashboard",
    element: (
      <RequireAuth>
        <DashboardPage />
      </RequireAuth>
    ),
  },
  {
    path: "/settings/general",
    element: <RequireAuth>{withSuspense(<SettingsGeneralPage />)}</RequireAuth>,
  },
  {
    path: "/settings/account",
    element: <RequireAuth>{withSuspense(<SettingsAccountPage />)}</RequireAuth>,
  },
  {
    path: "/settings/alert",
    element: <RequireAuth>{withSuspense(<SettingsAlertPage />)}</RequireAuth>,
  },
  {
    path: "/settings/report",
    element: <RequireAuth>{withSuspense(<SettingsReportPage />)}</RequireAuth>,
  },
  {
    path: "/settings/cloud",
    element: <RequireAuth>{withSuspense(<SettingsCloudPage />)}</RequireAuth>,
  },
])

export default router
