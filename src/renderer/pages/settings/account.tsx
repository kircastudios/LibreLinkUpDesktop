import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import SettingsLayout from "@/layouts/settings-layout"
import { getConnection } from "@/lib/linkup"
import { useAuthStore } from "@/stores/auth"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { useClearSession } from "@/hooks/session"

export default function SettingsAccountPage() {
  const { clearSession } = useClearSession()
  const { t } = useTranslation()
  const [connection, setConnection] = useState<{ firstName?: string; lastName?: string }>({})
  const token = useAuthStore((state) => state.token)
  const country = useAuthStore((state) => state.country)
  const accountId = useAuthStore((state) => state.accountId)

  const getConnectionData = async () => {
    try {
      const data = await getConnection({
        token: token ?? '',
        country: country ?? '',
        accountId: accountId ?? '',
      });

      if (data && typeof data === 'object' && 'error' in data) {
        if (data.error === 'UNAUTHORIZED') {
          clearSession();
        }
        return;
      }

      if (data) {
        setConnection(data);
      }
    } catch (error) {
      console.log('Unable to getConnection: ', error);
    }
  };

  useEffect(() => {
    getConnectionData()
  }, [])

  return (
    <SettingsLayout>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <p className="text-muted-foreground text-xs mb-2">{t('First Name')}</p>
          <Input placeholder={t('First Name')} value={connection?.firstName ?? ''} readOnly />
        </div>
        <div>
          <p className="text-muted-foreground text-xs mb-2">{t('Last Name')}</p>
          <Input placeholder={t('Last Name')} value={connection?.lastName ?? ''} readOnly />
        </div>
        <div>
          <Button onClick={clearSession} className="w-full">{t('Logout')}</Button>
        </div>
      </div>
    </SettingsLayout>
  )
}
