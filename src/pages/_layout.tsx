import '../styles.css';

import type { ReactNode } from 'react';

type RootLayoutProps = { children: ReactNode };

export default async function RootLayout({ children }: RootLayoutProps) {
  return (
    <div className="flex min-h-svh flex-col bg-paper text-ink antialiased">
      <meta
        name="description"
        content="Aula: corregí una clase entera con el mismo criterio y entendé qué reenseñar, con la rúbrica como contrato."
      />
      <header className="border-b border-line">
        <div className="mx-auto flex w-full max-w-5xl items-baseline justify-between gap-4 px-5 py-4">
          <span className="flex items-baseline gap-3">
            <span className="text-2xl font-semibold tracking-tight text-ink">
              Aula
            </span>
            <span className="hidden text-sm text-muted sm:inline">
              corrección con criterio
            </span>
          </span>
          <a
            href="https://subq.ai"
            target="_blank"
            rel="noreferrer"
            className="text-xs text-muted hover:text-ink"
          >
            con SubQ Savant ↗
          </a>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10">
        {children}
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-muted">
          <span>Las entregas se procesan para la corrección y no se guardan en este servidor.</span>
          <span>La nota final es tuya: la IA propone, la docente decide.</span>
        </div>
      </footer>
    </div>
  );
}

export const getConfig = async () => {
  return {
    render: 'static',
  } as const;
};
