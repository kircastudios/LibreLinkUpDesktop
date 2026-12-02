import { ReactNode, createContext, useContext, useEffect, useState } from "react"

export type ThemeType = "dark" | "light" | "system"

type ThemeProviderProps = {
  children: ReactNode
  defaultTheme?: ThemeType
  storageKey?: string
}

type ThemeProviderState = {
  theme: ThemeType
  setTheme: (theme: ThemeType) => void
}

const initialState: ThemeProviderState = {
  theme: "system",
  setTheme: (t: ThemeType) => {
    localStorage.setItem('vite-ui-theme', t)
  },
}

const ThemeProviderContext = createContext<ThemeProviderState>(initialState)

function isValidTheme(v: unknown): v is ThemeType {
  return v === "dark" || v === "light" || v === "system"
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  storageKey = "vite-ui-theme",
  ...props
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<ThemeType>(() => {
    const saved = localStorage.getItem(storageKey)
    return isValidTheme(saved) ? saved : defaultTheme
  })

  useEffect(() => {
    const root = window.document.documentElement

    const applyThemeClass = (t: ThemeType) => {
      root.classList.remove("light", "dark")
      if (t === "system") {
        const systemTheme = window.matchMedia("(prefers-color-scheme: dark)")
          .matches
          ? "dark"
          : "light"
        root.classList.add(systemTheme)
      } else {
        root.classList.add(t)
      }
    }

    applyThemeClass(theme)

    if (theme === "system") {
      const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)")
      const handleChange = () => applyThemeClass("system")
      mediaQuery.addEventListener("change", handleChange)
      return () => mediaQuery.removeEventListener("change", handleChange)
    }
    return undefined
  }, [theme])

  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== storageKey) return
      setTheme(isValidTheme(e.newValue) ? e.newValue : defaultTheme)
    }
    window.addEventListener("storage", handleStorage)
    return () => window.removeEventListener("storage", handleStorage)
  }, [storageKey, defaultTheme])

  const value = {
    theme,
    setTheme: (t: ThemeType) => {
      if (!isValidTheme(t)) return
      localStorage.setItem(storageKey, t)
      setTheme(t)
    },
  }

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const context = useContext(ThemeProviderContext)

  if (context === undefined)
    throw new Error("useTheme must be used within a ThemeProvider")

  return context
}
