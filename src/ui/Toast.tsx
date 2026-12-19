import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Info } from 'lucide-react';

export type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  leaving: boolean;
}

interface ToastValue {
  toast: (text: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const toast = useCallback((text: string, tone: ToastTone = 'info') => {
    const id = nextId.current++;
    setItems((list) => [...list.slice(-2), { id, text, tone, leaving: false }]);
    window.setTimeout(() => {
      setItems((list) => list.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    }, 2400);
    window.setTimeout(() => {
      setItems((list) => list.filter((item) => item.id !== id));
    }, 2700);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-viewport" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className={`toast ${item.tone} ${item.leaving ? 'out' : ''}`}>
            {item.tone === 'success' ? <Check size={16} /> : <Info size={16} />}
            {item.text}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
