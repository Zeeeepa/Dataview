
import React, { useState, useEffect } from 'react';
import { SettingsIcon, GithubIcon, ShieldCheckIcon, ShieldExclamationIcon, SyncIcon, XIcon, CheckCircleIcon, XCircleIcon, InformationCircleIcon } from '../icons';
import { Project, ProjectSyncSettings, ValidationResult } from '../../../types';
import { validateToken } from '../../services/githubService';
import { supabaseService } from '../../services/supabaseService';
import { LoadingSpinner } from '../Shared';
import { useToast } from '../../hooks/useToast';

// --- GitHubSettings ---
interface GitHubSettingsProps {
  currentToken: string;
  onSave: (token: string) => void;
  onRefetchRepositories: () => Promise<void>;
}

export const GitHubSettings: React.FC<GitHubSettingsProps> = ({ currentToken, onSave, onRefetchRepositories }) => {
  const [tokenInput, setTokenInput] = useState(currentToken);
  const [validationState, setValidationState] = useState<'idle' | 'validating' | 'valid' | 'invalid'>('idle');
  const [validationMessage, setValidationMessage] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const { addToast } = useToast();

  useEffect(() => {
    setTokenInput(currentToken);
    
    const validateCurrentToken = async () => {
      if (currentToken) {
        setValidationState('validating');
        setValidationMessage('Validating saved token...');
        const result = await validateToken('https://api.github.com', currentToken);
        if (result.success && result.user) {
          setValidationState('valid');
          setValidationMessage(`Token is valid for user: ${result.user.login}.`);
        } else {
          setValidationState('invalid');
          setValidationMessage(result.message || 'The saved token is invalid or has expired.');
        }
      } else {
        setValidationState('idle');
        setValidationMessage(null);
      }
    };

    validateCurrentToken();
  }, [currentToken]);
  
  const handleTokenInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setTokenInput(e.target.value);
      if (validationState !== 'idle') {
          setValidationState('idle');
          setValidationMessage(null);
      }
  };

  const handleValidateAndSave = async () => {
    const trimmedToken = tokenInput.trim();
    if (!trimmedToken) {
        setValidationState('invalid');
        setValidationMessage('Token cannot be empty.');
        addToast('Token cannot be empty.', 'error');
        return;
    }

    setValidationState('validating');
    setValidationMessage('Validating...');

    const result = await validateToken('https://api.github.com', trimmedToken);

    if (result.success && result.user) {
        setValidationState('valid');
        setValidationMessage(`Token is valid for user: ${result.user.login}.`);
        onSave(trimmedToken);
        addToast('GitHub token saved successfully.', 'success');
    } else {
        setValidationState('invalid');
        setValidationMessage(result.message);
        addToast(`Token validation failed: ${result.message || 'The token is invalid or has expired.'}`, 'error');
    }
  };

  const handleSyncNow = async () => {
      setIsSyncing(true);
      try {
          await onRefetchRepositories();
      } finally {
          setIsSyncing(false);
      }
  };

  const isUnchanged = currentToken === tokenInput.trim();

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-medium text-text-primary mb-4 flex items-center">
          <GithubIcon className="w-4 h-4 mr-2" />
          GitHub Authentication
        </h3>
        <p className="text-sm text-text-secondary mb-4">
          Manage your GitHub Personal Access Token. This is stored securely in your browser's local storage.
        </p>

        <div className="space-y-2">
          <label htmlFor="settings-github-token" className="block text-sm font-medium text-text-primary">
            GitHub Personal Access Token
          </label>
          <div className="relative">
            <input
              id="settings-github-token"
              type={'text'}
              value={tokenInput}
              onChange={handleTokenInputChange}
              className="w-full bg-primary border border-border-color rounded-md pl-4 pr-10 py-2 text-sm text-text-primary focus:outline-none focus:ring-2 focus:ring-accent"
              placeholder="ghp_... or github_pat_..."
            />
          </div>
        </div>
      </div>
      
       {validationState !== 'idle' && validationMessage && (
          <div className={`flex items-start gap-3 text-sm p-3 rounded-md ${
              validationState === 'valid' ? 'bg-success/10 text-success' : 
              validationState === 'invalid' ? 'bg-danger/10 text-danger' :
              'bg-tertiary text-text-secondary'
          }`}>
               {validationState === 'valid' && <ShieldCheckIcon className="w-5 h-5 shrink-0" />}
               {validationState === 'invalid' && <ShieldExclamationIcon className="w-5 h-5 shrink-0" />}
               {validationState === 'validating' && <LoadingSpinner className="w-5 h-5 shrink-0 text-text-secondary" />}
              <p className="flex-1">{validationMessage}</p>
          </div>
      )}

      <div className="bg-tertiary rounded-lg p-4">
        <h4 className="text-sm font-medium text-text-primary mb-2">Token Permissions Required</h4>
        <ul className="text-xs text-text-secondary space-y-1">
          <li>• <code>repo</code> - Access repository information</li>
          <li>• <code>read:org</code> - Read organization information</li>
        </ul>
      </div>

      <div className="flex gap-3 justify-end">
        <button
          onClick={handleSyncNow}
          disabled={validationState !== 'valid' || isSyncing}
          className="w-full sm:w-auto inline-flex justify-center items-center px-4 py-2 rounded-md transition-colors font-medium bg-tertiary text-text-primary hover:bg-border-color disabled:opacity-50"
        >
             {isSyncing ? <LoadingSpinner className="w-4 h-4 mr-2" /> : <SyncIcon className="w-4 h-4 mr-2" />}
             Sync Repo List
        </button>
        <button
          onClick={handleValidateAndSave}
          disabled={isUnchanged || validationState === 'validating'}
          className="w-full sm:w-auto inline-flex justify-center items-center px-4 py-2 rounded-md transition-colors font-semibold bg-accent text-white hover:bg-accent/80 disabled:bg-gray-500 disabled:cursor-not-allowed"
        >
          {validationState === 'validating' && tokenInput !== currentToken ? (
              <>
                <LoadingSpinner className="w-5 h-5 mr-2" />
                Validating...
              </>
          ) : (
             'Validate and Save Token'
          )}
        </button>
      </div>
    </div>
  );
};

// --- ValidationTab ---
export const ValidationTab: React.FC = () => {
    const [results, setResults] = useState<ValidationResult[] | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    
    const runValidation = async () => {
        setIsLoading(true);
        setResults(null);
        try {
            const validationResults = await supabaseService.validateSchema();
            setResults(validationResults);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'An unexpected error occurred during validation.';
            setResults([{ type: 'Connection', name: 'Validation Process', status: 'error', message, sourceFile: 'n/a' }]);
            console.error("Validation error:", error);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        runValidation();
    }, []);

    const ResultIcon = ({ status }: { status: 'success' | 'error' | 'warning' }) => {
        if (status === 'success') return <CheckCircleIcon className="w-5 h-5 text-success" />;
        if (status === 'error') return <XCircleIcon className="w-5 h-5 text-danger" />;
        return <InformationCircleIcon className="w-5 h-5 text-yellow-400" />;
    };

    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h3 className="text-sm font-medium text-text-primary mb-2 flex items-center gap-2">
                        <ShieldCheckIcon className="w-4 h-4" />
                        Database Schema Validation
                    </h3>
                    <p className="text-sm text-text-secondary">
                        Automatically verifies your Supabase schema against the local migration files.
                    </p>
                </div>
                <button
                    onClick={runValidation}
                    disabled={isLoading}
                    className="w-auto inline-flex justify-center items-center px-4 py-2 rounded-md font-semibold bg-accent text-white hover:bg-accent/80 disabled:bg-gray-500 shrink-0"
                >
                    {isLoading ? <LoadingSpinner className="w-5 h-5" /> : 'Re-run'}
                </button>
            </div>
            
            {isLoading && (
                <div className="flex justify-center items-center py-8 text-text-secondary">
                    <LoadingSpinner />
                    <span className="ml-2">Running validation...</span>
                </div>
            )}
            
            {results && !isLoading && (
                 <div className="space-y-2 max-h-96 overflow-y-auto pr-2">
                     <h4 className="text-sm font-semibold text-text-primary mb-2">Validation Results</h4>
                     {results.map((result, index) => (
                         <div key={index} className="bg-tertiary p-3 rounded-md flex items-start gap-3">
                            <div className="pt-0.5">
                                <ResultIcon status={result.status} />
                            </div>
                             <div className="flex-1">
                                 <p className="text-sm font-medium text-text-primary">
                                     <span className="font-mono text-xs bg-primary px-1.5 py-0.5 rounded mr-2">{result.type}</span>
                                     {result.name}
                                 </p>
                                 <p className="text-xs text-text-secondary mt-1">{result.message}</p>
                             </div>
                         </div>
                     ))}
                 </div>
            )}
        </div>
    );
};

// --- SettingsModal ---
interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    githubToken: string;
    onSaveToken: (token: string) => void;
    projects: Project[];
    onRefetchRepositories: () => Promise<void>;
    onUpdateSyncSetting: (projectId: string, settings: ProjectSyncSettings) => Promise<void>;
    onRefreshAllForkStatuses: (setProgress: (msg: string | null) => void) => Promise<void>;
    onSyncAllForks: (setProgress: (msg: string | null) => void) => Promise<void>;
    autoSyncOnLoad: boolean;
    onAutoSyncChange: (enabled: boolean) => void;
    autoSyncForksHourly: boolean;
    onAutoSyncForksHourlyChange: (enabled: boolean) => void;
    onFullReIndex: (setProgress: (msg: string | null) => void) => Promise<void>;
    onMasterSync: (setProgress: (msg: string | null) => void) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ 
    isOpen, onClose, githubToken, onSaveToken, onRefetchRepositories, autoSyncOnLoad, onAutoSyncChange, autoSyncForksHourly, onAutoSyncForksHourlyChange, onFullReIndex, onSyncAllForks, onMasterSync
}) => {
    const [activeTab, setActiveTab] = useState('general');
    const [isProcessing, setIsProcessing] = useState(false);
    const [progressMessage, setProgressMessage] = useState<string | null>(null);

    if (!isOpen) return null;

    const handleMasterSyncAction = async () => {
        setIsProcessing(true);
        setProgressMessage('Starting master sync...');
        try {
            await onMasterSync((msg) => setProgressMessage(msg));
            setTimeout(() => onClose(), 1500);
        } catch (e) {
            console.error(e);
        } finally {
            setIsProcessing(false);
            setProgressMessage(null);
        }
    };

    return (
        <div className="fixed inset-0 bg-black/70 z-[200] flex items-center justify-center p-4 overflow-y-auto" onClick={onClose}>
            <div className="bg-secondary border border-border-color rounded-lg shadow-2xl w-full max-w-3xl h-auto min-h-[50vh] max-h-[85vh] flex flex-col my-auto" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between p-4 border-b border-border-color shrink-0">
                    <h2 className="text-lg font-semibold text-text-primary">Settings</h2>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-tertiary"><XIcon className="w-5 h-5" /></button>
                </div>
                <div className="flex flex-1 overflow-hidden">
                    <aside className="w-48 bg-tertiary/30 border-r border-border-color p-2 flex flex-col gap-1 shrink-0">
                        {['General', 'GitHub', 'Validation'].map(tab => (
                            <button
                                key={tab}
                                onClick={() => setActiveTab(tab.toLowerCase())}
                                className={`px-3 py-2 text-left text-sm rounded-md ${activeTab === tab.toLowerCase() ? 'bg-accent/10 text-accent font-medium' : 'text-text-secondary hover:bg-tertiary hover:text-text-primary'}`}
                            >
                                {tab}
                            </button>
                        ))}
                    </aside>
                    <main className="flex-1 p-6 overflow-y-auto bg-primary">
                        {activeTab === 'general' && (
                            <div className="space-y-6">
                                <h3 className="text-lg font-medium text-text-primary">General Preferences</h3>
                                <div className="space-y-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium text-text-primary">Auto-sync on load</p>
                                            <p className="text-xs text-text-secondary">Automatically sync repositories when the app starts.</p>
                                        </div>
                                        <input type="checkbox" checked={autoSyncOnLoad} onChange={(e) => onAutoSyncChange(e.target.checked)} className="accent-accent" />
                                    </div>
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-sm font-medium text-text-primary">Hourly Fork Sync</p>
                                            <p className="text-xs text-text-secondary">Check for updates on forked repositories every hour.</p>
                                        </div>
                                        <input type="checkbox" checked={autoSyncForksHourly} onChange={(e) => onAutoSyncForksHourlyChange(e.target.checked)} className="accent-accent" />
                                    </div>
                                    <hr className="border-border-color" />
                                    
                                    <h3 className="text-sm font-medium text-text-primary flex items-center mb-2">
                                      <SyncIcon className="w-4 h-4 mr-2" />
                                      Catalog Maintenance
                                    </h3>
                                    <div className="bg-tertiary/50 border border-border-color/50 p-4 rounded-lg space-y-4">
                                        <div>
                                            <div className="flex justify-between items-start mb-2">
                                                <h5 className="text-sm font-semibold text-text-primary">Sync & Index Catalog</h5>
                                            </div>
                                            <p className="text-xs text-text-secondary mb-3">
                                              Performs a comprehensive update:
                                              <br/>1. Retrieve latest project list from GitHub.
                                              <br/>2. Update all forked packages (Merge from Upstream).
                                              <br/>3. Re-index file trees and statistics.
                                            </p>
                                            <button
                                              onClick={handleMasterSyncAction}
                                              disabled={isProcessing}
                                              className="w-full flex items-center justify-center gap-2 px-4 py-3 bg-accent hover:bg-accent/80 text-white font-bold rounded-md transition-colors disabled:opacity-50 shadow-lg shadow-accent/20"
                                            >
                                              {isProcessing ? <LoadingSpinner className="w-4 h-4"/> : <SyncIcon className="w-4 h-4"/>}
                                              {isProcessing ? (progressMessage || 'Processing...') : 'Start Sync & Index'}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                        {activeTab === 'github' && (
                            <GitHubSettings currentToken={githubToken} onSave={onSaveToken} onRefetchRepositories={onRefetchRepositories} />
                        )}
                        {activeTab === 'validation' && <ValidationTab />}
                    </main>
                </div>
            </div>
        </div>
    );
};

// --- SettingsButton ---
export const SettingsButton: React.FC<{ onClick: () => void }> = ({ onClick }) => {
    return (
        <button onClick={onClick} className="p-2 text-text-secondary hover:text-text-primary hover:bg-tertiary rounded-full transition-colors">
            <SettingsIcon className="w-5 h-5" />
        </button>
    );
};
