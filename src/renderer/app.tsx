import { RouterProvider } from "react-router-dom"
import { AnimatePresence } from "framer-motion"
import router from "@/routes"
import "@/globals.css"
import "@/custom.css"
import "@/i18n/config"
import { useEffect } from "react"
import { getWindowMode, setLocalStorageWindowMode } from "@/lib/utils";

export default function App() {
  useEffect(() => {
    const handleLogout = () => {
      window.location.reload();
    };

    const unsubscribe = window.electron.ipcRenderer.on('logout-event', handleLogout);

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    async function fetchAndStoreWindowMode() {
      const mode = await getWindowMode();
      setLocalStorageWindowMode(mode);
    }

    fetchAndStoreWindowMode();
  }, []);

  return (
    <AnimatePresence>
      <RouterProvider router={router} />
    </AnimatePresence>
  )
}
