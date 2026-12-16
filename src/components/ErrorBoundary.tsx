import React from 'react';
import { Scale } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Ocurrió un error inesperado en la sala.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-[#090d16] px-4 py-12 text-slate-100">
          <div className="max-w-md rounded-xl border border-slate-800 bg-[#0e1525] p-6 text-center space-y-4">
            <Scale className="mx-auto h-8 w-8 text-[#d4af37]" aria-hidden="true" />
            <h1 className="font-judicial text-2xl font-bold text-white">
              Interrupción en el Tribunal
            </h1>
            <p className="text-xs text-slate-400 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-[#d4af37] px-5 py-2.5 text-xs font-bold text-[#090d16] hover:bg-[#e5c453] cursor-pointer"
            >
              Recargar Tribunal
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
