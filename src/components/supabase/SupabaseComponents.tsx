
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { XIcon, CheckIcon, SupabaseIcon, ClipboardCopyIcon, CheckCircleIcon, XCircleIcon, InformationCircleIcon, ShieldCheckIcon, ChevronDownIcon, ChevronUpIcon } from '../icons';
import { loadAllMigrations, MigrationData } from '../../../supabase/migrations';
import { LoadingSpinner } from '../Shared';
import { supabaseService } from '../../services/supabaseService';
import { ValidationResult } from '../../../types';

declare var hljs: any;

// --- SupabaseModal ---

interface SupabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type TabId = 'validation' | 'combined';

const ResultIcon: React.FC<{ status: 'success' | 'error' | 'warning' }> = ({ status }) => {
    if (status === 'success') return <CheckCircleIcon className="w-5 h-5 text-success" />;
    if (status === 'error') return <XCircleIcon className="w-5 h-5 text-danger" />;
    return <InformationCircleIcon className="w-5 h-5 text-yellow-400" />;
};

const SchemaValidationView: React.FC<{ migrationData: MigrationData | null }> = ({ migrationData }) => {
    const [results, setResults] = useState<ValidationResult[] | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());

    const runValidation = async () => {
        setIsLoading(true);
        setResults(null);
        try {
            const validationResults = await supabaseService.validateSchema();
            setResults(validationResults);
        } catch (error) {
            const message = error instanceof Error ? error.message : 'An unexpected error occurred during validation.';
            setResults([{ type: 'Connection', name: 'Validation Process', status: 'error', message, sourceFile: 'Connection' }]);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => { runValidation(); }, []);
    
    const groupedByFile = useMemo(() => {
        if (!results || !migrationData) return [];
    
        const groups: Record<string, ValidationResult[]> = {};
        results.forEach(result => {
            const fileKey = result.sourceFile || (result.type === 'Connection' ? 'Connection' : 'unsourced');
            if (!groups[fileKey]) groups[fileKey] = [];
            groups[fileKey].push(result);
        });
    
        const finalGroups: { fileName: string; results: ValidationResult[]; overallStatus: 'success' | 'error' | 'warning' }[] = [];
        
        if (groups['Connection']) {
            finalGroups.push({
                fileName: 'Connection',
                results: groups['Connection'],
                overallStatus: groups['Connection'].some(r => r.status === 'error') ? 'error' : 'success'
            });
        }
    
        migrationData.manifest.migrations.forEach(fileName => {
            const fileResults = groups[fileName] || [];
            const hasError = fileResults.some(r => r.status === 'error');
            const hasWarning = fileResults.some(r => r.status === 'warning');
            
            let overallStatus: 'success' | 'error' | 'warning' = 'success';
            if (hasError) overallStatus = 'error';
            else if (hasWarning) overallStatus = 'warning';
    
            finalGroups.push({ fileName, results: fileResults, overallStatus });
        });
    
        if (groups['unsourced']) {
            finalGroups.push({
                fileName: 'unsourced',
                results: groups['unsourced'],
                overallStatus: 'warning'
            });
        }
    
        return finalGroups;
    }, [results, migrationData]);

    const toggleFile = (fileName: string) => {
        setExpandedFiles(prev => {
            const newSet = new Set(prev);
            if (newSet.has(fileName)) newSet.delete(fileName);
            else newSet.add(fileName);
            return newSet;
        });
    };
    
    const copyFileContent = (fileName: string) => {
        const content = migrationData?.sqlParts[fileName];
        if (content) navigator.clipboard.writeText(content);
    };

    if (isLoading) {
        return (
            <div className="flex justify-center items-center py-8 text-text-secondary">
                <LoadingSpinner />
                <span className="ml-2">Running validation...</span>
            </div>
        );
    }
    
    return (
        <div className="space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h3 className="text-sm font-medium text-text-primary mb-2 flex items-center gap-2">
                        <ShieldCheckIcon className="w-4 h-4" />
                        Database Schema Validation
                    </h3>
                    <p className="text-sm text-text-secondary">Verifies your Supabase schema against local migration files.</p>
                </div>
                <button onClick={runValidation} disabled={isLoading} className="w-auto inline-flex justify-center items-center px-4 py-2 rounded-md font-semibold bg-accent text-white hover:bg-accent/80 disabled:bg-gray-500 shrink-0">
                    {isLoading ? <LoadingSpinner className="w-5 h-5" /> : 'Re-run'}
                </button>
            </div>

            <div className="space-y-2">
                {groupedByFile.map(({ fileName, results, overallStatus }) => {
                    const isExpanded = expandedFiles.has(fileName);
                    if (fileName === 'Connection') {
                        const result = results[0];
                        return (
                            <div key="connection" className="bg-tertiary rounded-md border border-border-color/50 p-3">
                                <div className="flex items-start gap-3">
                                    <div className="pt-0.5"><ResultIcon status={result.status} /></div>
                                    <div>
                                        <p className="text-sm font-semibold text-text-primary">{result.name}</p>
                                        <p className="text-xs text-text-secondary mt-1">{result.message}</p>
                                    </div>
                                </div>
                            </div>
                        );
                    }

                    return (
                        <div key={fileName} className="bg-tertiary rounded-md border border-border-color/50">
                            <div className="flex items-center justify-between p-3 cursor-pointer hover:bg-primary/30" onClick={() => toggleFile(fileName)}>
                                <div className="flex items-center gap-3">
                                    <ResultIcon status={overallStatus} />
                                    <span className="font-mono text-sm text-text-primary">{fileName}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    {fileName !== 'unsourced' && <button onClick={(e) => { e.stopPropagation(); copyFileContent(fileName); }} className="px-2 py-1 text-xs text-text-secondary hover:bg-primary rounded-md">Copy SQL</button>}
                                    {isExpanded ? <ChevronUpIcon className="w-5 h-5 text-text-secondary" /> : <ChevronDownIcon className="w-5 h-5 text-text-secondary" />}
                                </div>
                            </div>
                            {isExpanded && (
                                <div className="border-t border-border-color/50 p-3 space-y-2">
                                    {results.length > 0 ? (
                                        results.map((result, index) => (
                                            <div key={index} className="flex items-start gap-3 pl-4 border-l-2 border-border-color/50">
                                                <div className="pt-0.5"><ResultIcon status={result.status} /></div>
                                                <div>
                                                    <p className="text-sm text-text-primary">
                                                        <span className="font-mono text-xs bg-primary px-1.5 py-0.5 rounded mr-2">{result.type}</span>
                                                        {result.name}
                                                    </p>
                                                    <p className="text-xs text-text-secondary mt-1">{result.message}</p>
                                                    {result.details && result.details.length > 0 && (
                                                        <ul className="mt-2 text-xs text-text-secondary/80 list-disc pl-5 space-y-1">
                                                            {result.details.map((detail, i) => <li key={i}>{detail}</li>)}
                                                        </ul>
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                    ) : (
                                        <div className="flex items-start gap-3 pl-4">
                                            <div className="pt-0.5"><InformationCircleIcon className="w-5 h-5 text-text-secondary" /></div>
                                            <div>
                                                <p className="text-sm text-text-primary">No Validatable Objects Found</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export const SupabaseModal: React.FC<SupabaseModalProps> = ({ isOpen, onClose }) => {
    const [isAllCopied, setIsAllCopied] = useState(false);
    const [activeTab, setActiveTab] = useState<TabId>('validation');
    const [fullSql, setFullSql] = useState('');
    const codeRef = useRef<HTMLElement>(null);
    const [isLoadingSchema, setIsLoadingSchema] = useState(true);
    const [schemaError, setSchemaError] = useState<string | null>(null);
    const [migrationData, setMigrationData] = useState<MigrationData | null>(null);

    useEffect(() => {
        if (isOpen) {
            setActiveTab('validation');
            setIsLoadingSchema(true);
            setSchemaError(null);
            loadAllMigrations()
                .then(data => {
                    setMigrationData(data);
                    const header = `-- GitHub Project Catalog: Combined Schema Script\n\n`;
                    const scriptParts = data.manifest.migrations.map(fileName => data.sqlParts[fileName] || '');
                    setFullSql(header + scriptParts.join('\n\n'));
                    setIsLoadingSchema(false);
                })
                .catch(err => {
                    setSchemaError(err.message);
                    setIsLoadingSchema(false);
                });
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isLoadingSchema && activeTab === 'combined' && codeRef.current && fullSql) {
            codeRef.current.textContent = fullSql;
            if ((window as any).hljs) (window as any).hljs.highlightElement(codeRef.current);
        }
    }, [isLoadingSchema, fullSql, activeTab]);

    const handleCopyAll = () => {
        if (fullSql) {
            navigator.clipboard.writeText(fullSql);
            setIsAllCopied(true);
            setTimeout(() => setIsAllCopied(false), 2000);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-[200] flex items-center justify-center p-4 overflow-y-auto" onClick={onClose}>
            <div className="bg-secondary border border-border-color rounded-lg shadow-2xl w-full max-w-4xl h-auto min-h-[50vh] max-h-[90vh] flex flex-col my-auto" onClick={e => e.stopPropagation()}>
                <header className="p-4 border-b border-border-color flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-3">
                        <SupabaseIcon className="w-6 h-6 text-green-500" />
                        <h2 className="text-lg font-semibold text-text-primary">Supabase Tools</h2>
                    </div>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-tertiary"><XIcon className="w-5 h-5"/></button>
                </header>
                
                <div className="p-4 flex-1 flex flex-col overflow-hidden">
                    <div className="mb-2 bg-tertiary p-1 rounded-lg flex items-center gap-1 self-start">
                        <button onClick={() => setActiveTab('validation')} className={`px-4 py-2 text-sm font-medium rounded-md ${activeTab === 'validation' ? 'bg-primary shadow' : 'text-text-secondary hover:bg-primary/50'}`}>Schema Validation</button>
                        <button onClick={() => setActiveTab('combined')} className={`px-4 py-2 text-sm font-medium rounded-md ${activeTab === 'combined' ? 'bg-primary shadow' : 'text-text-secondary hover:bg-primary/50'}`}>Combined Script</button>
                    </div>

                    <div className="flex-1 bg-primary border border-border-color rounded-lg overflow-auto relative">
                        {activeTab === 'validation' && (
                            <div className="p-6">
                                <SchemaValidationView migrationData={migrationData} />
                            </div>
                        )}
                        {activeTab === 'combined' && (
                           isLoadingSchema ? <div className="flex-1 h-full flex items-center justify-center"><LoadingSpinner /></div> :
                           schemaError ? <div className="p-4 text-danger">{schemaError}</div> :
                           <pre className="h-full w-full text-sm font-mono"><code ref={codeRef} className="language-sql p-4 block"></code></pre>
                        )}
                    </div>
                </div>

                <footer className="bg-tertiary px-6 py-4 flex justify-between items-center rounded-b-lg shrink-0 border-t border-border-color">
                    <a href="https://supabase.com/dashboard/project/vxhkrtjohqokpecbedru/sql/new" target="_blank" rel="noopener noreferrer" className="text-sm text-accent hover:underline">
                        Open Supabase SQL Editor
                    </a>
                    {activeTab === 'combined' && (
                        <button onClick={handleCopyAll} disabled={isLoadingSchema || !!schemaError} className="px-4 py-2 rounded-md bg-accent text-white font-semibold hover:bg-accent/80 transition-colors flex items-center gap-2 disabled:bg-gray-500">
                            {isAllCopied ? <CheckIcon className="w-5 h-5" /> : <ClipboardCopyIcon className="w-5 h-5" />}
                            {isAllCopied ? 'Copied All!' : 'Copy All SQL'}
                        </button>
                    )}
                </footer>
            </div>
        </div>
    );
};

// --- SupabaseStatus ---

interface SupabaseStatusProps {
    isSchemaSynced: boolean | null;
    onClick: () => void;
}

export const SupabaseStatus: React.FC<SupabaseStatusProps> = ({ isSchemaSynced, onClick }) => {
    return (
        <button onClick={onClick} className="flex items-center gap-2 px-2 py-1 hover:bg-tertiary rounded-md transition-colors" title="Supabase Connection Status">
            <SupabaseIcon className={`w-5 h-5 ${isSchemaSynced === true ? 'text-green-500' : isSchemaSynced === false ? 'text-danger' : 'text-gray-500'}`} />
            {isSchemaSynced === false && <span className="flex h-2 w-2 relative"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-danger opacity-75"></span><span className="relative inline-flex rounded-full h-2 w-2 bg-danger"></span></span>}
        </button>
    );
};
