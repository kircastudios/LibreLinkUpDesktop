import { ReactNode, useEffect } from 'react';
import { ThemeProvider } from '@/components/theme-provider';
import { useTranslation } from 'react-i18next';
import { MainTransition } from '@/components/tranisition-provider';
import { closeCurrentWindow, cn, minimizeCurrentWindow } from '@/lib/utils';
import { Toaster } from 'sonner';
import { useAuthStore } from '@/stores/auth';
import { Cross2Icon, MinusIcon } from '@radix-ui/react-icons';

type Props = {
  className?: string;
  children: ReactNode;
};

export function PublicLayout({ children, className }: Props) {
  const { i18n } = useTranslation();
  const language = useAuthStore((state) => state.language);

  useEffect(() => {
    if (language) {
      i18n.changeLanguage(language);
    }
  }, [language]);

  // Primary main window is frameless (overlay / overlayTransparent), so provide
  // a clean draggable top strip with minimize/close buttons on Login & Onboarding.
  const isFramelessPrimary =
    typeof window !== 'undefined' &&
    !new URLSearchParams(window.location.search).has('route');

  return (
    <ThemeProvider>
      <div className="h-screen flex flex-col bg-background text-foreground overflow-hidden">
        {isFramelessPrimary && (
          <div className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-border/60 bg-background/95 draggable select-none">
            <span className="text-xs font-medium text-muted-foreground">
              LibreLinkUp Desktop
            </span>
            <div className="flex items-center gap-1 no-draggable">
              <button
                type="button"
                aria-label="Minimize"
                onClick={minimizeCurrentWindow}
                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              >
                <MinusIcon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Close"
                onClick={closeCurrentWindow}
                className="p-1 rounded hover:bg-destructive hover:text-destructive-foreground text-muted-foreground transition-colors"
              >
                <Cross2Icon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        <Toaster richColors />
        <MainTransition
          className={cn('overflow-y-auto flex-1', className)}
        >
          {children}
        </MainTransition>
      </div>
    </ThemeProvider>
  );
}
