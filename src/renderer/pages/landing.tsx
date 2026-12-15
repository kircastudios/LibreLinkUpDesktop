import { useEffect } from "react"
import { useNavigate } from "react-router-dom"
import { PublicLayout } from "@/layouts/public-layout"
import { clearRedirectTo, getRedirectTo } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth"
import logo from "../../../assets/logo.png"

const ALLOWED_REDIRECT_ROUTES = new Set([
  '/settings/general',
  '/settings/alert',
  '/settings/report',
  '/settings/cloud',
  '/settings/account',
  '/onboarding',
  '/dashboard',
  '/login',
])

export default function LandingPage() {
  const navigate = useNavigate()

  useEffect(() => {
    const routeParam = new URLSearchParams(window.location.search).get('route')
    if (routeParam && ALLOWED_REDIRECT_ROUTES.has(routeParam)) {
      navigate(routeParam, { replace: true })
      return
    }

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    ;(async () => {
      const redirectTo = await getRedirectTo()
      if (cancelled) return
      if (redirectTo && ALLOWED_REDIRECT_ROUTES.has(redirectTo)) {
        clearRedirectTo()
        navigate(redirectTo, { replace: true })
        return
      }
      const { token, onboardingCompleted } = useAuthStore.getState()
      if (token) {
        navigate('/dashboard', { replace: true })
        return
      }
      timer = setTimeout(() => {
        if (!cancelled) {
          if (!onboardingCompleted) {
            navigate('/onboarding', { replace: true })
          } else {
            navigate('/login', { replace: true })
          }
        }
      }, 250)
    })()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [navigate])

  return (
    <PublicLayout
      className="flex justify-center items-center"
    >
      <div className="flex flex-col items-center gap-3 animate-pulse pt-24">
        <img src={logo} width={80} />
        <h2 className="font-semibold">LibreLinkUp Desktop</h2>
      </div>
    </PublicLayout>
  )
}
