import type { ReactElement } from "react"
import { createMemoryRouter, Navigate } from "react-router-dom"
import LandingPage from "@/pages/landing"
import LoginPage from "@/pages/login"
import DashboardPage from "@/pages/dashboard"
import SettingsGeneralPage from "@/pages/settings/general"
import SettingsAccountPage from "@/pages/settings/account"
import SettingsAlertPage from "@/pages/settings/alert"
import SettingsReportPage from "@/pages/settings/report"
import SettingsCloudPage from "@/pages/settings/cloud"
import OnboardingPage from "@/pages/onboarding"
import { useAuthStore } from "@/stores/auth"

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
  { path: "/login", element: <PublicOnly><LoginPage /></PublicOnly> },
  { path: "/onboarding", element: <OnboardingPage /> },
  { path: "/dashboard", element: <RequireAuth><DashboardPage /></RequireAuth> },
  { path: "/settings/general", element: <RequireAuth><SettingsGeneralPage /></RequireAuth> },
  { path: "/settings/account", element: <RequireAuth><SettingsAccountPage /></RequireAuth> },
  { path: "/settings/alert", element: <RequireAuth><SettingsAlertPage /></RequireAuth> },
  { path: "/settings/report", element: <RequireAuth><SettingsReportPage /></RequireAuth> },
  { path: "/settings/cloud", element: <RequireAuth><SettingsCloudPage /></RequireAuth> },
])

export default router
