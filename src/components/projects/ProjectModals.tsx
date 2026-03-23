
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Project, TreeNode, ForkDiffData, ProjectList, ChatMessage, ChangedFile, ModuleInfo } from '../../../types';
import { LoadingSpinner } from '../Shared';
import { 
    XIcon, FolderIcon, DocumentIcon, CubeIcon, CodeIcon, CheckIcon, TrashIcon, 
    EyeIcon, EyeSlashIcon, SparklesIcon, SyncIcon, PaperAirplaneIcon, 
    ClockIcon, PlusIcon, LayersIcon, ChevronRightIcon, ChevronDownIcon, 
    ExternalLinkIcon, RepoForkedIcon, ExpandAllIcon, CollapseAllIcon, DatabaseIcon, TagIcon
} from '../icons';
import { ReadmeViewer, CodeViewer } from './FileViewers';
import { supabaseService } from '../../services/supabaseService';
import { formatNumber, formatBytes, timeAgo, extractErrorMessage, safeStringify } from '../../utils/formatters';
import { getCommitsDifference, syncForkRepo, fetchFilesContent } from '../../services/githubService';
import { getProjectChatResponse, generateSetupScript, generateDataFlowGraph } from '../../services/geminiService';
import { v4 as uuidv4 } from 'uuid';
// @ts-ignore
import { marked } from 'marked';
import { useToast } from '../../hooks/useToast';
import mermaid from 'mermaid';

// --- Mermaid Viewer ---
const MermaidViewer: React.FC<{ graphDefinition: string }> = ({ graphDefinition }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [svg, setSvg] = useState<string>('');
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'loose', flowchart: { htmlLabels: false } });
        const renderGraph = async () => {
            try {
                if (!graphDefinition) return;
                const id = `mermaid-${uuidv4()}`;
                const { svg } = await mermaid.render(id, graphDefinition);
                setSvg(svg);
                setError(null);
            } catch (e: any) {
                console.error("Mermaid Render Error", e);
                setError("Failed to render graph.");
            }
        };
        renderGraph();
    }, [graphDefinition]);

    if (error) return <div className="p-8 text-center text-text-secondary">{error}</div>;
    return <div className="w-full h-full overflow-auto p-4 flex items-center justify-center bg-primary" ref={containerRef} dangerouslySetInnerHTML={{ __html: svg }} />;
};

// --- ProjectAnalystChat ---
interface ProjectAnalystChatProps {
    project: Project;
    fileTree?: TreeNode[];
    githubToken: string;
    githubApiUrl: string;
}

const ProjectAnalystChat: React.FC<ProjectAnalystChatProps> = ({ project, fileTree, githubToken, githubApiUrl }) => {
    const [messages, setMessages] = useState<ChatMessage[]>([
        { id: '1', role: 'assistant', content: `Hello! I've analyzed **${project.name}**. Ask me about the tech stack, variables, or code logic.` }
    ]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    const processToolCalls = async (toolCalls: any[]): Promise<ChatMessage[]> => {
        const responses: ChatMessage[] = [];
        for (const toolCall of toolCalls) {
            let result = { success: false, details: 'Unknown function or error.' };
            try {
                if (toolCall.name === 'read_file_content') {
                    const { filePath } = toolCall.args;
                    const owner = project.githubMetadata?.owner.login;
                    const repo = project.name;
                    if (owner && repo) {
                        const contents = await fetchFilesContent(githubApiUrl, owner, repo, githubToken, [filePath]);
                        if (contents && contents.length > 0 && contents[0].content) {
                            result = { success: true, details: contents[0].content.substring(0, 15000) };
                        } else {
                            result = { success: false, details: `File '${filePath}' not found.` };
                        }
                    }
                }
            } catch (e: any) {
                result = { success: false, details: `Execution error: ${e.message}` };
            }
            responses.push({
                id: uuidv4(), role: 'tool', content: safeStringify(result),
                toolCallId: toolCall.id, toolCalls: [{ name: toolCall.name, args: toolCall.args }]
            });
        }
        return responses;
    };

    const handleSend = async (overrideInput?: string) => {
        const textToSend = overrideInput || input;
        if (!textToSend.trim() || isLoading) return;
        const userMsg: ChatMessage = { id: uuidv4(), role: 'user', content: textToSend };
        const newMessages = [...messages, userMsg];
        setMessages(newMessages);
        setInput('');
        setIsLoading(true);
        try {
            const [symbols, contextData] = await Promise.all([
                supabaseService.getProjectSymbols(project.id),
                supabaseService.getContext(project.githubMetadata?.fullName || project.name)
            ]);
            const response = await getProjectChatResponse(newMessages, project, symbols, contextData, fileTree);
            let aiMsg: ChatMessage = { id: uuidv4(), role: 'assistant', content: response.text || '' };
            if (response.functionCalls && response.functionCalls.length > 0) {
                aiMsg.toolCalls = response.functionCalls;
                const msgsWithToolCall = [...newMessages, aiMsg];
                setMessages(msgsWithToolCall);
                const toolResponses = await processToolCalls(response.functionCalls);
                const msgsWithToolResponses = [...msgsWithToolCall, ...toolResponses];
                setMessages(msgsWithToolResponses);
                const followUpResponse = await getProjectChatResponse(msgsWithToolResponses, project, symbols, contextData, fileTree);
                const finalAiMsg: ChatMessage = { id: uuidv4(), role: 'assistant', content: followUpResponse.text || "Processed." };
                setMessages(prev => [...prev, finalAiMsg]);
            } else {
                setMessages(prev => [...prev, aiMsg]);
            }
        } catch (e: any) {
            setMessages(prev => [...prev, { id: uuidv4(), role: 'system', content: `Error: ${e.message}` }]);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="flex flex-col h-full bg-primary/30">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.map(msg => (
                    <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[85%] rounded-lg p-3 text-sm ${
                            msg.role === 'user' ? 'bg-accent/20 text-text-primary' : 
                            msg.role === 'system' ? 'bg-danger/10 text-danger border border-danger/20' : 
                            'bg-tertiary text-text-primary border border-border-color'
                        }`}>
                            {msg.content ? (
                                <div className="prose prose-invert max-w-none text-xs" dangerouslySetInnerHTML={{ __html: marked.parse(msg.content) as string }} />
                            ) : msg.toolCalls ? (
                                <div className="flex flex-col gap-1">
                                    <span className="italic text-xs opacity-70 flex items-center gap-1"><LoadingSpinner className="w-3 h-3"/> Reading code...</span>
                                </div>
                            ) : null}
                        </div>
                    </div>
                ))}
                {isLoading && <div className="text-text-secondary text-xs ml-2 italic animate-pulse">Thinking...</div>}
                <div ref={messagesEndRef} />
            </div>
            <div className="p-3 border-t border-border-color bg-secondary">
                <div className="relative">
                    <input type="text" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleSend()} placeholder={`Ask Architect...`} className="w-full bg-primary border border-border-color rounded-full pl-4 pr-12 py-2 text-sm focus:border-accent outline-none" />
                    <button onClick={() => handleSend()} disabled={isLoading || !input.trim()} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 bg-accent text-white rounded-full hover:bg-accent/80 disabled:opacity-50"><PaperAirplaneIcon className="w-4 h-4" /></button>
                </div>
            </div>
        </div>
    );
};

// --- ProjectFileTreeModal ---

interface ProjectFileTreeModalProps {
    project: Project;
    githubToken: string;
    githubApiUrl: string;
    onClose: () => void;
    onSelectUser?: (username: string) => void;
    onIndexProject?: (project: Project) => void;
    onRefreshProject?: (project: Project) => Promise<void>;
    onProjectUpdate?: (projectId: string, updates: Partial<Project>) => void;
    onDelete?: () => void;
    initialPath?: string;
}

const getLanguageEmoji = (fileName: string): string => {
    const extension = fileName.split('.').pop()?.toLowerCase();
    switch (extension) {
        case 'js': return '🟡'; case 'jsx': return '⚛️'; case 'ts': return '🔵'; case 'tsx': return '⚛️';
        case 'json': return '{}'; case 'html': return '🌐'; case 'css': return '🎨'; case 'md': return '📝';
        case 'py': return '🐍'; case 'java': return '☕'; case 'go': return '🐹'; case 'rs': return '🦀';
        case 'dockerfile': return '🐳'; case 'yml': case 'yaml': return '📜'; default: return '📄';
    }
};

const filterTree = (nodes: TreeNode[], term: string): TreeNode[] => {
    if (!term) return nodes;
    const lower = term.toLowerCase();
    const recursiveFilter = (node: TreeNode): TreeNode | null => {
        if (node.type === 'blob') return node.path.toLowerCase().includes(lower) ? node : null;
        if (node.type === 'tree' && node.children) {
            const children = node.children.map(recursiveFilter).filter((n): n is TreeNode => n !== null);
            if (children.length > 0 || node.path.toLowerCase().includes(lower)) return { ...node, children };
        }
        return null;
    };
    return nodes.map(recursiveFilter).filter((n): n is TreeNode => n !== null);
};

// Helper to recursively get all folder paths for "Expand All"
const getAllFolderPaths = (nodes: TreeNode[]): string[] => {
    let paths: string[] = [];
    nodes.forEach(node => {
        if (node.type === 'tree') {
            paths.push(node.path);
            if (node.children) {
                paths = paths.concat(getAllFolderPaths(node.children));
            }
        }
    });
    return paths;
};

export const ProjectFileTreeModal: React.FC<ProjectFileTreeModalProps> = ({ project, githubToken, githubApiUrl, onClose, onSelectUser, onIndexProject, onRefreshProject, onProjectUpdate, onDelete, initialPath }) => {
    const [tree, setTree] = useState<TreeNode[]>(project.fileTree || []);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
    const [selectedFile, setSelectedFile] = useState<string | null>(initialPath || null);
    const [searchTerm, setSearchTerm] = useState('');
    const [activeTab, setActiveTab] = useState<'code' | 'ai' | 'setup' | 'flow'>('code');
    
    const [generatedScript, setGeneratedScript] = useState('');
    const [isGeneratingScript, setIsGeneratingScript] = useState(false);
    const [flowGraph, setFlowGraph] = useState<string>('');
    const [isGeneratingFlow, setIsGeneratingFlow] = useState(false);

    useEffect(() => {
        if (project.fileTree && project.fileTree.length > 0) {
            setTree(project.fileTree);
            setError(null);
        }
    }, [project.fileTree]);

    useEffect(() => {
        if (!project.fileTree || project.fileTree.length === 0) {
            setIsLoading(true);
            supabaseService.getProjectFull(project.id)
                .then(fullProject => {
                    if (fullProject?.fileTree && fullProject.fileTree.length > 0) {
                        setTree(fullProject.fileTree);
                        if (onProjectUpdate) onProjectUpdate(project.id, { fileTree: fullProject.fileTree });
                    } else {
                        // Tree is missing in DB too.
                        // Check if we can trigger index.
                        if (fullProject?.githubMetadata?.analysis_status !== 'indexing' && fullProject?.githubMetadata?.analysis_status !== 'queued') {
                             if (onIndexProject) {
                                 onIndexProject(project);
                                 // Optimistic update to show loading immediately
                                 if (onProjectUpdate) onProjectUpdate(project.id, { githubMetadata: { ...project.githubMetadata!, analysis_status: 'queued' } });
                             } else {
                                 setError("File tree unindexed and auto-indexer unavailable.");
                             }
                        } else {
                            // If it IS indexing, just wait (UI shows spinner via isIndexing check in grid, but here we can just show message)
                            setError("Indexing in progress... please wait.");
                        }
                    }
                })
                .catch(err => setError(extractErrorMessage(err)))
                .finally(() => setIsLoading(false));
        }
    }, [project.id]);

    const filteredTree = useMemo(() => filterTree(tree, searchTerm), [tree, searchTerm]);

    const handleNodeClick = (node: TreeNode) => {
        if (node.type === 'tree') {
            setExpandedNodes(prev => {
                const next = new Set(prev);
                if (next.has(node.path)) next.delete(node.path);
                else next.add(node.path);
                return next;
            });
        } else {
            setSelectedFile(node.path);
            setActiveTab('code');
        }
    };

    const handleExpandAll = () => {
        const allPaths = getAllFolderPaths(filteredTree);
        setExpandedNodes(new Set(allPaths));
    };

    const handleCollapseAll = () => {
        setExpandedNodes(new Set());
    };

    const handleGenerateScript = async () => {
        setIsGeneratingScript(true);
        const script = await generateSetupScript(project, project.techStack?.variableDefaults || {});
        setGeneratedScript(script);
        setIsGeneratingScript(false);
    };

    const handleGenerateFlow = async () => {
        setIsGeneratingFlow(true);
        const graph = await generateDataFlowGraph(project);
        setFlowGraph(graph);
        setIsGeneratingFlow(false);
    };

    const renderTree = (nodes: TreeNode[], depth = 0) => {
        return nodes.map(node => (
            <div key={node.path}>
                <div 
                    className={`flex items-center gap-1 py-1 px-2 cursor-pointer text-sm hover:bg-accent/10 transition-colors ${selectedFile === node.path ? 'bg-accent/20 text-accent font-medium' : 'text-text-secondary'}`}
                    style={{ paddingLeft: `${depth * 12 + 8}px` }}
                    onClick={() => handleNodeClick(node)}
                >
                    {node.type === 'tree' ? (
                        expandedNodes.has(node.path) ? <ChevronDownIcon className="w-3.5 h-3.5" /> : <ChevronRightIcon className="w-3.5 h-3.5" />
                    ) : <span className="w-3.5" />}
                    {node.type === 'tree' ? <FolderIcon className="w-4 h-4" /> : <span>{getLanguageEmoji(node.path)}</span>}
                    <span className="truncate">{node.path.split('/').pop()}</span>
                </div>
                {node.type === 'tree' && expandedNodes.has(node.path) && node.children && renderTree(node.children, depth + 1)}
            </div>
        ));
    };

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
            <div className="bg-secondary border border-border-color rounded-lg shadow-2xl w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
                {/* Header */}
                <header className="flex flex-col p-4 border-b border-border-color shrink-0 bg-tertiary gap-3">
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-bold text-text-primary flex items-center gap-2 truncate">
                           <CodeIcon className="w-5 h-5 text-accent"/> 
                           <a href={project.githubMetadata?.htmlUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline transition-colors">
                               {project.name}
                           </a>
                        </h2>
                        <div className="flex bg-primary rounded-md p-1 gap-1">
                            {['code', 'ai', 'setup', 'flow'].map(tab => (
                                <button key={tab} onClick={() => setActiveTab(tab as any)} className={`px-3 py-1 text-xs font-medium rounded capitalize ${activeTab === tab ? 'bg-accent text-white' : 'text-text-secondary hover:text-text-primary'}`}>{tab === 'ai' ? 'Architect' : tab}</button>
                            ))}
                            <button onClick={onClose} className="p-1 ml-2 rounded-full hover:bg-primary"><XIcon className="w-5 h-5" /></button>
                        </div>
                    </div>
                    
                    {/* Metadata Row */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-text-secondary">
                        <span className="flex items-center gap-1" title="Files"><DocumentIcon className="w-3.5 h-3.5"/> {formatNumber(project.fileCount || 0)}</span>
                        <span className="flex items-center gap-1" title="LOC"><CodeIcon className="w-3.5 h-3.5"/> {formatNumber(project.totalLinesOfCode || 0)}</span>
                        <span className="flex items-center gap-1" title="Size"><DatabaseIcon className="w-3.5 h-3.5"/> {formatBytes((project.githubMetadata?.size || 0) * 1024)}</span>
                        {project.moduleCount !== undefined && project.moduleCount > 0 && <span className="flex items-center gap-1 text-accent" title="Modules"><CubeIcon className="w-3.5 h-3.5"/> {project.moduleCount} Modules</span>}
                        {project.githubMetadata?.pushedAt && <span className="flex items-center gap-1" title="Last Push"><ClockIcon className="w-3.5 h-3.5"/> {timeAgo(project.githubMetadata.pushedAt)}</span>}
                        {project.githubMetadata?.isFork && (
                             <span className={`flex items-center gap-1 px-1.5 py-0.5 rounded border ${project.githubMetadata.syncInfo?.behindBy ? 'bg-amber-500/10 border-amber-500/20 text-amber-500' : 'bg-green-500/10 border-green-500/20 text-green-500'}`}>
                                <RepoForkedIcon className="w-3.5 h-3.5"/> 
                                {project.githubMetadata.syncInfo?.behindBy ? `${project.githubMetadata.syncInfo.behindBy} behind` : 'Synced'}
                            </span>
                        )}
                        {project.githubMetadata?.topics && project.githubMetadata.topics.length > 0 && (
                            <div className="flex items-center gap-1 overflow-hidden">
                                <TagIcon className="w-3.5 h-3.5"/>
                                <div className="flex gap-1">
                                    {project.githubMetadata.topics.slice(0, 3).map(t => <span key={t} className="bg-primary border border-border-color px-1.5 rounded text-[10px]">{t}</span>)}
                                    {project.githubMetadata.topics.length > 3 && <span className="text-[10px] opacity-60">+{project.githubMetadata.topics.length - 3}</span>}
                                </div>
                            </div>
                        )}
                    </div>
                </header>

                <div className="flex-1 flex overflow-hidden">
                    <aside className="w-72 border-r border-border-color flex flex-col bg-tertiary/20">
                        <div className="p-2 border-b border-border-color flex gap-2">
                            <input type="text" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Filter files..." className="flex-1 min-w-0 bg-primary border border-border-color rounded px-3 py-1.5 text-xs focus:border-accent outline-none" />
                            <button onClick={handleExpandAll} title="Expand All" className="p-1.5 bg-primary border border-border-color rounded hover:bg-accent/10 hover:text-accent hover:border-accent transition-colors"><ExpandAllIcon className="w-3.5 h-3.5"/></button>
                            <button onClick={handleCollapseAll} title="Collapse All" className="p-1.5 bg-primary border border-border-color rounded hover:bg-accent/10 hover:text-accent hover:border-accent transition-colors"><CollapseAllIcon className="w-3.5 h-3.5"/></button>
                        </div>
                        <div className="flex-1 overflow-y-auto custom-scrollbar">
                            {isLoading ? <div className="p-4 text-center"><LoadingSpinner /></div> : error ? <div className="p-4 text-xs text-danger text-center">{error}</div> : renderTree(filteredTree)}
                        </div>
                    </aside>
                    <main className="flex-1 overflow-hidden bg-primary flex flex-col">
                        {activeTab === 'code' && (selectedFile ? <CodeViewer project={project} filePath={selectedFile} githubToken={githubToken} githubApiUrl={githubApiUrl} /> : <ReadmeViewer project={project} githubToken={githubToken} githubApiUrl={githubApiUrl} />)}
                        {activeTab === 'ai' && <ProjectAnalystChat project={project} fileTree={tree} githubToken={githubToken} githubApiUrl={githubApiUrl} />}
                        {activeTab === 'setup' && (
                             <div className="p-6 overflow-y-auto">
                                 <div className="flex items-center justify-between mb-4">
                                     <h3 className="font-semibold">Setup Guide</h3>
                                     <button onClick={handleGenerateScript} disabled={isGeneratingScript} className="px-4 py-1.5 bg-accent text-white text-xs rounded-md flex items-center gap-2">
                                         {isGeneratingScript ? <LoadingSpinner className="w-4 h-4"/> : <SparklesIcon className="w-4 h-4"/>} Generate
                                     </button>
                                 </div>
                                 {generatedScript ? <pre className="bg-tertiary p-4 rounded border border-border-color text-xs overflow-x-auto font-mono">{generatedScript}</pre> : <div className="text-center text-text-secondary py-10">Context-aware setup scripts powered by AI.</div>}
                             </div>
                        )}
                        {activeTab === 'flow' && (
                            <div className="flex flex-col h-full">
                                <div className="p-4 border-b border-border-color flex justify-between items-center">
                                     <h3 className="font-semibold">Dependency Map</h3>
                                     <button onClick={handleGenerateFlow} disabled={isGeneratingFlow} className="px-4 py-1.5 bg-accent text-white text-xs rounded-md flex items-center gap-2">
                                         {isGeneratingFlow ? <LoadingSpinner className="w-4 h-4"/> : <LayersIcon className="w-4 h-4"/>} Render
                                     </button>
                                </div>
                                <div className="flex-1 overflow-hidden bg-tertiary/10">
                                    {flowGraph ? <MermaidViewer graphDefinition={flowGraph} /> : <div className="flex items-center justify-center h-full text-text-secondary">Visualize codebase flow.</div>}
                                </div>
                            </div>
                        )}
                    </main>
                </div>
            </div>
        </div>
    );
};

// --- ModuleListModal ---

interface ModuleListModalProps {
    project: Project;
    githubToken: string;
    githubApiUrl: string;
    onClose: () => void;
    onIndexProject?: (project: Project) => void;
}

export const ModuleListModal: React.FC<ModuleListModalProps> = ({ project, onClose, onIndexProject }) => {
    const [modules, setModules] = useState<ModuleInfo[]>(project.moduleFiles || []);
    const [isLoading, setIsLoading] = useState(false);
    const { addToast } = useToast();

    // Lazy load full project data if modules are missing (they are stripped from list view for performance)
    useEffect(() => {
        if (!project.moduleFiles || project.moduleFiles.length === 0) {
            const fetchFullDetails = async () => {
                setIsLoading(true);
                try {
                    const fullProject = await supabaseService.getProjectFull(project.id);
                    if (fullProject && fullProject.moduleFiles && fullProject.moduleFiles.length > 0) {
                        setModules(fullProject.moduleFiles);
                    }
                } catch (e) {
                    console.error("Failed to fetch full project details", e);
                } finally {
                    setIsLoading(false);
                }
            };
            fetchFullDetails();
        }
    }, [project.id]);

    const handleReIndex = () => {
        if (onIndexProject) {
            onIndexProject(project);
            onClose();
            addToast(`Queued re-indexing for ${project.name}`, 'success');
        }
    };
    
    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-secondary border border-border-color rounded-lg shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <header className="p-4 border-b border-border-color flex items-center justify-between bg-tertiary">
                    <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
                        <CubeIcon className="w-5 h-5 text-accent" /> Modules & Packages
                        <span className="text-xs font-normal text-text-secondary opacity-60 ml-2">({modules.length})</span>
                    </h2>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-primary"><XIcon className="w-5 h-5" /></button>
                </header>
                <div className="overflow-y-auto custom-scrollbar flex-1 bg-primary">
                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center p-20 text-text-secondary">
                            <LoadingSpinner className="mb-2" />
                            <p>Loading module details...</p>
                        </div>
                    ) : modules.length === 0 ? (
                        <div className="p-10 text-center text-text-secondary flex flex-col items-center gap-4">
                            <p className="italic">No modules detected. Ensure the project has been indexed.</p>
                            {onIndexProject && (
                                <button 
                                    onClick={handleReIndex}
                                    className="px-4 py-2 bg-tertiary border border-border-color hover:bg-accent/10 hover:border-accent text-sm rounded-md flex items-center gap-2 transition-colors"
                                >
                                    <SyncIcon className="w-4 h-4" /> Re-Index Project
                                </button>
                            )}
                        </div>
                    ) : (
                        <table className="w-full text-left border-collapse">
                            <thead className="bg-tertiary sticky top-0 z-10 border-b border-border-color">
                                <tr>
                                    <th className="p-4 text-[10px] font-bold text-text-secondary uppercase tracking-wider">Module / Namespace</th>
                                    <th className="p-4 text-[10px] font-bold text-text-secondary uppercase tracking-wider">Type</th>
                                    <th className="p-4 text-[10px] font-bold text-text-secondary uppercase tracking-wider">Dependencies</th>
                                    <th className="p-4 text-[10px] font-bold text-text-secondary uppercase tracking-wider text-right">LOC</th>
                                    <th className="p-4 text-[10px] font-bold text-text-secondary uppercase tracking-wider text-right">Files</th>
                                </tr>
                            </thead>
                            <tbody>
                                {modules.map((m, i) => (
                                    <tr key={i} className="border-b border-border-color hover:bg-tertiary/20 transition-colors group">
                                        <td className="p-4">
                                            <div className="text-sm font-semibold text-text-primary group-hover:text-accent transition-colors">{m.name || 'Root'}</div>
                                            <div className="text-[10px] text-text-secondary font-mono mt-1 opacity-70">{m.path}</div>
                                        </td>
                                        <td className="p-4">
                                            <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase border ${
                                                m.type === 'npm' ? 'bg-red-500/10 text-red-500 border-red-500/20' :
                                                m.type === 'go' ? 'bg-cyan-500/10 text-cyan-500 border-cyan-500/20' :
                                                m.type === 'cargo' ? 'bg-orange-500/10 text-orange-500 border-orange-500/20' :
                                                m.type === 'pip' ? 'bg-yellow-500/10 text-yellow-500 border-yellow-500/20' :
                                                'bg-gray-500/10 text-gray-400 border-gray-500/20'
                                            }`}>{m.type === 'unknown' ? 'N/A' : (m.type || 'Unknown')}</span>
                                        </td>
                                        <td className="p-4">
                                            {m.dependencies && m.dependencies.length > 0 ? (
                                                <div className="flex flex-wrap gap-1 max-w-md">
                                                    {m.dependencies.slice(0, 5).map((dep, idx) => (
                                                        <span key={idx} className="text-[10px] bg-tertiary px-1.5 py-0.5 rounded border border-border-color/50 text-text-secondary">{dep}</span>
                                                    ))}
                                                    {m.dependencies.length > 5 && <span className="text-[10px] text-text-secondary opacity-50">+{m.dependencies.length - 5} more</span>}
                                                </div>
                                            ) : (
                                                <span className="text-[10px] text-text-secondary opacity-30 italic">
                                                    {m.type === 'unknown' ? 'Parser unavailable' : 'None detected'}
                                                </span>
                                            )}
                                        </td>
                                        <td className="p-4 text-sm text-text-secondary text-right font-mono">{formatNumber(m.loc || 0)}</td>
                                        <td className="p-4 text-sm text-text-secondary text-right font-mono">{formatNumber(m.fileCount || 0)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </div>
        </div>
    );
};

// --- ForkDiffModal ---
interface ForkDiffModalProps {
    isOpen: boolean;
    onClose: () => void;
    owner: string;
    repoName: string;
    parentRepo: string;
    parentUrl: string;
    apiUrl: string;
    token: string;
    onDiffLoaded: (diff: ForkDiffData) => void;
    onSyncComplete: (success: boolean) => Promise<void>;
    initialDiffData?: ForkDiffData | null;
    recentLineChanges?: number;
    forkMonthlyNetChange?: number;
    forkMonthlyAdditions?: number;
    forkMonthlyDeletions?: number;
    forkMonthlyCommitCount?: number;
    defaultBranch: string;
}

export const ForkDiffModal: React.FC<ForkDiffModalProps> = ({ 
    isOpen, onClose, owner, repoName, parentRepo, parentUrl, apiUrl, token, 
    onDiffLoaded, onSyncComplete, initialDiffData, defaultBranch 
}) => {
    const [diff, setDiff] = useState<ForkDiffData | null>(initialDiffData || null);
    const [isLoading, setIsLoading] = useState(!initialDiffData);
    const [isSyncing, setIsSyncing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const { addToast } = useToast();

    const loadDiff = useCallback(async () => {
        setIsLoading(true);
        setError(null);
        try {
            const data = await getCommitsDifference(apiUrl, owner, repoName, token);
            setDiff(data);
            onDiffLoaded(data);
        } catch (err: any) {
            setError(extractErrorMessage(err));
        } finally {
            setIsLoading(false);
        }
    }, [apiUrl, owner, repoName, token, onDiffLoaded]);

    useEffect(() => {
        if (isOpen && !diff) {
            loadDiff();
        }
    }, [isOpen, diff, loadDiff]);

    const handleSync = async () => {
        setIsSyncing(true);
        try {
            await syncForkRepo(apiUrl, owner, repoName, defaultBranch, token);
            addToast("Fork synchronized successfully", "success");
            await onSyncComplete(true);
            onClose();
        } catch (err: any) {
            addToast(`Sync failed: ${extractErrorMessage(err)}`, "error");
        } finally {
            setIsSyncing(false);
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-secondary border border-border-color rounded-lg shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <header className="p-4 border-b border-border-color flex items-center justify-between bg-tertiary shrink-0">
                    <div className="flex items-center gap-2">
                        <RepoForkedIcon className="w-5 h-5 text-accent" />
                        <h2 className="text-lg font-bold text-text-primary">Fork Comparison</h2>
                    </div>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-primary"><XIcon className="w-5 h-5" /></button>
                </header>

                <div className="flex-1 overflow-y-auto p-4 custom-scrollbar bg-primary">
                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center py-20">
                            <LoadingSpinner />
                            <p className="mt-4 text-text-secondary">Comparing with {parentRepo}...</p>
                        </div>
                    ) : error ? (
                        <div className="bg-danger/10 border border-danger/20 text-danger p-4 rounded-md text-center">
                            <p className="font-semibold">Failed to load comparison</p>
                            <p className="text-sm">{error}</p>
                            <button onClick={loadDiff} className="mt-4 px-4 py-2 bg-danger text-white rounded-md hover:bg-danger/80">Retry</button>
                        </div>
                    ) : diff ? (
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                                <div className="bg-tertiary p-4 rounded-lg border border-border-color">
                                    <p className="text-xs text-text-secondary uppercase font-bold tracking-widest mb-1">Status</p>
                                    <div className="flex items-center gap-2">
                                        <span className={`text-2xl font-mono font-bold ${diff.behindBy > 0 ? 'text-amber-400' : 'text-success'}`}>
                                            {diff.behindBy > 0 ? `${diff.behindBy} Behind` : 'Up to date'}
                                        </span>
                                    </div>
                                    <p className="text-[10px] text-text-secondary mt-1">Missed commits</p>
                                </div>
                                <div className="bg-tertiary p-4 rounded-lg border border-border-color">
                                    <p className="text-xs text-text-secondary uppercase font-bold tracking-widest mb-1">Missed Lines</p>
                                    <div className="flex flex-col font-mono">
                                        <span className="text-lg text-success">+{formatNumber(diff.additions)}</span>
                                        <span className="text-lg text-danger">-{formatNumber(diff.deletions)}</span>
                                    </div>
                                </div>
                                <div className="bg-tertiary p-4 rounded-lg border border-border-color">
                                    <p className="text-xs text-text-secondary uppercase font-bold tracking-widest mb-1">Ahead</p>
                                    <span className="text-2xl font-mono font-bold text-accent">{diff.aheadBy}</span>
                                    <p className="text-[10px] text-text-secondary mt-1">Local only commits</p>
                                </div>
                                <div className="bg-tertiary p-4 rounded-lg border border-border-color flex flex-col justify-center">
                                     <button 
                                        onClick={handleSync}
                                        disabled={isSyncing || diff.behindBy === 0}
                                        className="w-full py-2 bg-accent text-white rounded-md font-bold disabled:opacity-50 flex items-center justify-center gap-2 hover:bg-accent/80 transition-colors"
                                    >
                                        {isSyncing ? <LoadingSpinner className="w-4 h-4" /> : <SyncIcon className="w-4 h-4" />}
                                        Merge From Parent
                                    </button>
                                </div>
                            </div>

                            {diff.commits.length > 0 && (
                                <div>
                                    <h3 className="text-sm font-bold text-text-primary mb-3 flex items-center gap-2">
                                        <ClockIcon className="w-4 h-4 text-text-secondary" /> Missed Commits (Range Overview)
                                    </h3>
                                    <div className="space-y-2">
                                        {diff.commits.slice(0, 10).map((commit) => (
                                            <div key={commit.sha} className="bg-tertiary/50 p-3 rounded-md border border-border-color/50 flex items-center justify-between group">
                                                <div className="min-w-0">
                                                    <p className="text-sm text-text-primary font-medium truncate">{commit.message}</p>
                                                    <p className="text-[10px] text-text-secondary mt-0.5">
                                                        {commit.author.login} • {timeAgo(commit.author.date)} • <span className="font-mono">{commit.sha.substring(0, 7)}</span>
                                                    </p>
                                                </div>
                                                <a href={commit.html_url} target="_blank" rel="noreferrer" className="p-1.5 text-text-secondary hover:text-accent opacity-0 group-hover:opacity-100 transition-all">
                                                    <ExternalLinkIcon className="w-4 h-4" />
                                                </a>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {diff.changedFiles.length > 0 && (
                                <div>
                                    <h3 className="text-sm font-bold text-text-primary mb-3 flex items-center gap-2">
                                        <CodeIcon className="w-4 h-4 text-text-secondary" /> Files to Update ({diff.changedFiles.length})
                                    </h3>
                                    <div className="max-h-60 overflow-y-auto border border-border-color rounded-md">
                                        {diff.changedFiles.map((file, i) => (
                                            <div key={i} className="p-2 border-b border-border-color last:border-0 flex items-center justify-between text-xs hover:bg-tertiary/20">
                                                <div className="flex items-center gap-2 truncate">
                                                    <DocumentIcon className="w-3.5 h-3.5 text-text-secondary" />
                                                    <span className="truncate font-mono">{file.filename}</span>
                                                </div>
                                                <div className="flex items-center gap-2 shrink-0 font-mono">
                                                    <span className="text-success">+{file.additions}</span>
                                                    <span className="text-danger">-{file.deletions}</span>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
};

// --- ManageListsModal ---
interface ManageListsModalProps {
    isOpen: boolean;
    onClose: () => void;
    lists: ProjectList[];
    repoListMembership: Record<string, string[]>;
    onConfirmDelete: (list: ProjectList) => Promise<void>;
    onEditList: (id: string, name: string, color: string) => Promise<void>;
    onCreateList: (name: string, color: string) => Promise<ProjectList>;
    onToggleListVisibility: (id: string, hidden: boolean) => Promise<void>;
}

export const ManageListsModal: React.FC<ManageListsModalProps> = ({ 
    isOpen, onClose, lists, onConfirmDelete, onEditList, onCreateList, onToggleListVisibility 
}) => {
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editName, setEditName] = useState('');
    const [editColor, setEditColor] = useState('#34D399');
    const [isCreating, setIsCreating] = useState(false);
    const { addToast } = useToast();

    const handleStartEdit = (list: ProjectList) => {
        setEditingId(list.id);
        setEditName(list.name);
        setEditColor(list.color);
    };

    const handleSaveEdit = async () => {
        if (!editingId || !editName.trim()) return;
        try {
            await onEditList(editingId, editName.trim(), editColor);
            setEditingId(null);
            addToast("List updated", "success");
        } catch (e) {
            addToast("Failed to update list", "error");
        }
    };

    const handleCreate = async () => {
        if (!editName.trim()) return;
        try {
            await onCreateList(editName.trim(), editColor);
            setIsCreating(false);
            setEditName('');
            addToast("List created", "success");
        } catch (e) {
            addToast("Failed to create list", "error");
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={onClose}>
            <div className="bg-secondary border border-border-color rounded-lg shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <header className="p-4 border-b border-border-color flex items-center justify-between bg-tertiary shrink-0">
                    <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
                        <PlusIcon className="w-5 h-5 text-accent" /> Manage Project Lists
                    </h2>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-primary"><XIcon className="w-5 h-5" /></button>
                </header>

                <div className="flex-1 overflow-y-auto p-4 custom-scrollbar bg-primary">
                    <div className="space-y-3">
                        {lists.map(list => {
                            const isEditing = editingId === list.id;
                            return (
                                <div key={list.id} className="bg-tertiary p-3 rounded-md border border-border-color flex items-center justify-between group">
                                    {isEditing ? (
                                        <div className="flex-1 flex items-center gap-3">
                                            <input type="color" value={editColor} onChange={e => setEditColor(e.target.value)} className="w-8 h-8 rounded bg-transparent border-none p-0 cursor-pointer" />
                                            <input type="text" value={editName} onChange={e => setEditName(e.target.value)} className="flex-1 bg-primary border border-border-color rounded px-2 py-1 text-sm text-text-primary focus:border-accent outline-none" autoFocus />
                                            <button onClick={handleSaveEdit} className="p-1.5 text-success hover:bg-success/10 rounded"><CheckIcon className="w-5 h-5" /></button>
                                            <button onClick={() => setEditingId(null)} className="p-1.5 text-text-secondary hover:bg-tertiary rounded"><XIcon className="w-5 h-5" /></button>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="flex items-center gap-3 min-w-0">
                                                <div style={{ backgroundColor: list.color }} className="w-3 h-3 rounded-full shrink-0 shadow-sm border border-white/10"></div>
                                                <span className="text-sm font-semibold text-text-primary truncate">{list.name}</span>
                                                {list.isHidden && <span className="text-[10px] bg-tertiary px-1.5 py-0.5 rounded text-text-secondary border border-border-color flex items-center gap-1"><EyeSlashIcon className="w-2.5 h-2.5" /> Hidden</span>}
                                            </div>
                                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                <button onClick={() => onToggleListVisibility(list.id, !list.isHidden)} className="p-1.5 text-text-secondary hover:text-text-primary rounded hover:bg-primary" title={list.isHidden ? "Show List" : "Hide List"}>
                                                    {list.isHidden ? <EyeIcon className="w-4 h-4" /> : <EyeSlashIcon className="w-4 h-4" />}
                                                </button>
                                                <button onClick={() => handleStartEdit(list)} className="p-1.5 text-text-secondary hover:text-accent rounded hover:bg-primary" title="Edit List">
                                                    <CodeIcon className="w-4 h-4" />
                                                </button>
                                                <button onClick={() => onConfirmDelete(list)} className="p-1.5 text-text-secondary hover:text-danger rounded hover:bg-primary" title="Delete List">
                                                    <TrashIcon className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </>
                                    )}
                                </div>
                            );
                        })}

                        {isCreating ? (
                            <div className="bg-accent/5 p-3 rounded-md border border-accent/20 flex items-center gap-3">
                                <input type="color" value={editColor} onChange={e => setEditColor(e.target.value)} className="w-8 h-8 rounded bg-transparent border-none p-0 cursor-pointer" />
                                <input type="text" value={editName} onChange={e => setEditName(e.target.value)} placeholder="New list name..." className="flex-1 bg-primary border border-border-color rounded px-2 py-1 text-sm text-text-primary focus:border-accent outline-none" autoFocus />
                                <button onClick={handleCreate} className="p-1.5 text-accent hover:bg-accent/10 rounded font-bold text-sm">Create</button>
                                <button onClick={() => setIsCreating(false)} className="p-1.5 text-text-secondary hover:bg-tertiary rounded"><XIcon className="w-5 h-5" /></button>
                            </div>
                        ) : (
                            <button onClick={() => { setIsCreating(true); setEditName(''); setEditColor('#34D399'); }} className="w-full py-3 border-2 border-dashed border-border-color rounded-md text-text-secondary hover:text-accent hover:border-accent hover:bg-accent/5 transition-all text-sm font-medium flex items-center justify-center gap-2">
                                <PlusIcon className="w-4 h-4" /> Create New List
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
