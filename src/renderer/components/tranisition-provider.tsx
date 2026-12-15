import { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type MainTransitionProps = {
  children: ReactNode;
  className?: string;
  style?: CSSProperties | undefined;
};

// Lightweight CSS-only transition — avoids loading framer-motion runtime in the always-open overlay window
export function MainTransition({
  children,
  className,
  style,
}: MainTransitionProps) {
  return (
    <div
      className={cn('animate-in fade-in duration-200', className)}
      style={style}
    >
      {children}
    </div>
  );
}

type HeaderTransitionProps = {
  children: ReactNode;
};

export function HeaderTransition({ children }: HeaderTransitionProps) {
  return (
    <main className="motion__container animate-in fade-in duration-200">
      {children}
    </main>
  );
}
