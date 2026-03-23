
import React, { createContext, useState, useContext, useCallback, ReactNode } from 'react';
import { ToastContainer } from '../components/Shared';

type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: number | string;
  message: string;
  type: ToastType;
}

interface ToastContextType {
  addToast: (message: string, type: ToastType, options?: { id?: string }) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};

export const ToastProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((message: string, type: ToastType, options?: { id?: string }) => {
    const newId = options?.id || (Date.now() + Math.random());
    setToasts(prevToasts => {
        const existingToastIndex = options?.id ? prevToasts.findIndex(t => t.id === options.id) : -1;
        if (existingToastIndex > -1) {
            const newToasts = [...prevToasts];
            newToasts[existingToastIndex] = { ...newToasts[existingToastIndex], message, type };
            return newToasts;
        }
        return [...prevToasts, { id: newId, message, type }];
    });
  }, []);

  const removeToast = useCallback((id: number | string) => {
    setToasts(prevToasts => prevToasts.filter(toast => toast.id !== id));
  }, []);

  const value = { addToast };

  return React.createElement(
    React.Fragment,
    null,
    React.createElement(ToastContext.Provider, { value: value }, children),
    React.createElement(ToastContainer, { toasts: toasts, removeToast: removeToast })
  );
};
