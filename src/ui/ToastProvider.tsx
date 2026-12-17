import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Toast, ToastContainer } from 'react-bootstrap';

export type ToastVariant = 'success' | 'danger' | 'warning' | 'info';

export interface ToastInput {
  title?: string;
  body: string;
  variant?: ToastVariant;
}

interface ToastItem extends Required<Omit<ToastInput, 'variant'>> {
  id: number;
  variant: ToastVariant;
}

interface ToastApi {
  notify: (input: ToastInput) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const DEFAULT_TITLES: Record<ToastVariant, string> = {
  success: 'Готово',
  danger: 'Ошибка',
  warning: 'Внимание',
  info: 'Информация',
};

/** Доступ к всплывающим уведомлениям: `const notify = useToast()`. */
export function useToast(): ToastApi['notify'] {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast должен использоваться внутри <ToastProvider>');
  return api.notify;
}

/** Провайдер уведомлений: показывает до четырёх последних toast-сообщений. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const notify = useCallback((input: ToastInput) => {
    nextId.current += 1;
    const variant = input.variant ?? 'info';
    const item: ToastItem = {
      id: nextId.current,
      title: input.title ?? DEFAULT_TITLES[variant],
      body: input.body,
      variant,
    };
    setItems((prev) => [...prev.slice(-3), item]);
  }, []);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const api = useMemo<ToastApi>(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastContainer position="bottom-end" className="p-3" style={{ zIndex: 1080 }}>
        {items.map((item) => {
          const textClass = item.variant === 'warning' ? 'text-dark' : 'text-white';
          return (
            <Toast
              key={item.id}
              bg={item.variant}
              onClose={() => dismiss(item.id)}
              delay={6500}
              autohide
            >
              <Toast.Header closeButton>
                <strong className="me-auto">{item.title}</strong>
              </Toast.Header>
              <Toast.Body className={textClass} style={{ whiteSpace: 'pre-line' }}>
                {item.body}
              </Toast.Body>
            </Toast>
          );
        })}
      </ToastContainer>
    </ToastContext.Provider>
  );
}
