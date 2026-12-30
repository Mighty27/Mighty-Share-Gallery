import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Terjadi kesalahan saat memproses data aplikasi.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string' && parsed.error) {
        message = parsed.error.includes('Missing or insufficient permissions')
          ? 'Akses ke data ditolak oleh aturan keamanan Firestore.'
          : parsed.error;
      }
    } catch {
      if (error.message) {
        message = error.message;
      }
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8F9FA] dark:bg-[#0A0A0B] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl p-6 text-center space-y-4 shadow-sm">
            <div className="w-11 h-11 mx-auto rounded-xl bg-[#FFF1F2] text-[#BE123C] dark:bg-[#4C0519] dark:text-[#FDA4AF] flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-semibold text-[#111827] dark:text-[#F4F4F5]">
                Terjadi Gangguan Aplikasi
              </h1>
              <p className="text-xs text-[#6B7280] dark:text-[#A1A1AA] leading-relaxed">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white dark:text-[#111827] bg-[#111827] dark:bg-[#F4F4F5] hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Coba Lagi
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
