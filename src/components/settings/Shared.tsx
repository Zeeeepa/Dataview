
import React from 'react';
import { Toast } from '../../hooks/useToast';
import { CheckCircleIcon, XCircleIcon, InformationCircleIcon } from '../icons';

// --- LoadingSpinner ---
export const LoadingSpinner: React.FC<{ className?: string }> = ({ className = "w-6 h-6" }) => {
    return (
        <svg className={`animate-spin text-accent ${className}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
    );
};

// --- ConfirmationModal ---
interface ConfirmationModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    message: string;
}

export const ConfirmationModal: React.FC<ConfirmationModalProps> = ({ isOpen, onClose, onConfirm, title, message }) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-secondary border border-border-color rounded-lg p-6 w-full max-w-sm shadow-xl" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-semibold text-text-primary mb-2">{title}</h3>
                <p className="text-sm text-text-secondary mb-6">{message}</p>
                <div className="flex justify-end gap-3">
                    <button onClick={onClose} className="px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary rounded-md hover:bg-tertiary">Cancel</button>
                    <button onClick={() => { onConfirm(); onClose(); }} className="px-4 py-2 text-sm font-medium bg-danger text-white rounded-md hover:bg-danger/80">Confirm</button>
                </div>
            </div>
        </div>
    );
};

// --- ApiStatus ---
interface ApiStatusProps {
    status: {
        core: { limit: number | null; remaining: number | null; reset: number | null };
        search: { limit: number | null; remaining: number | null; reset: number | null };
    };
}

export const ApiStatus: React.FC<ApiStatusProps> = ({ status }) => {
    const getStatusColor = (remaining: number | null, limit: number | null) => {
        if (remaining === null || limit === null) return 'bg-gray-500';
        const percent = remaining / limit;
        if (percent > 0.5) return 'bg-success';
        if (percent > 0.2) return 'bg-yellow-500';
        return 'bg-danger';
    };

    return (
        <div className="flex items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5" title="Core API Rate Limit">
                <div className={`w-2 h-2 rounded-full ${getStatusColor(status.core.remaining, status.core.limit)}`}></div>
                <span className="text-text-secondary">API: {status.core.remaining ?? '-'}/{status.core.limit ?? '-'}</span>
            </div>
            <div className="flex items-center gap-1.5" title="Search API Rate Limit">
                <div className={`w-2 h-2 rounded-full ${getStatusColor(status.search.remaining, status.search.limit)}`}></div>
                <span className="text-text-secondary">Search: {status.search.remaining ?? '-'}/{status.search.limit ?? '-'}</span>
            </div>
        </div>
    );
};

// --- SubTabs ---
interface SubTabsProps {
    tabs: { id: string; label: string }[];
    activeTab: string;
    onTabClick: (id: string) => void;
    className?: string;
}

export const SubTabs: React.FC<SubTabsProps> = ({ tabs, activeTab, onTabClick, className = '' }) => {
    return (
        <div className={`flex items-center border-b border-border-color ${className}`}>
            {tabs.map(tab => (
                <button
                    key={tab.id}
                    onClick={() => onTabClick(tab.id)}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                        activeTab === tab.id
                            ? 'border-accent text-accent'
                            : 'border-transparent text-text-secondary hover:text-text-primary hover:border-border-color'
                    }`}
                >
                    {tab.label}
                </button>
            ))}
        </div>
    );
};

// --- ToastContainer ---
interface ToastContainerProps {
    toasts: Toast[];
    removeToast: (id: number | string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, removeToast }) => {
    return (
        <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
            {toasts.map((toast) => (
                <div 
                    key={toast.id} 
                    className={`flex items-center gap-3 p-4 rounded-md shadow-lg border border-border-color min-w-[300px] animate-fade-in-right ${
                        toast.type === 'success' ? 'bg-secondary text-success' :
                        toast.type === 'error' ? 'bg-secondary text-danger' :
                        'bg-secondary text-text-primary'
                    }`}
                >
                    {toast.type === 'success' && <CheckCircleIcon className="w-5 h-5" />}
                    {toast.type === 'error' && <XCircleIcon className="w-5 h-5" />}
                    {(toast.type === 'info' || toast.type === 'warning') && <InformationCircleIcon className="w-5 h-5 text-accent" />}
                    <p className="text-sm flex-1">{toast.message}</p>
                    <button onClick={() => removeToast(toast.id)} className="text-text-secondary hover:text-text-primary">
                        &times;
                    </button>
                </div>
            ))}
        </div>
    );
};
