
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Project, ProjectList, ChatMessage, CodeSymbol } from '../../../types';
import { getAiChatResponse, runSwarmAnalysis, generateEmbedding } from '../../services/geminiService';
import { supabaseService } from '../../services/supabaseService';
import { fetchFilesContent, searchCodeGlobally } from '../../services/githubService';
import { SparklesIcon, XIcon, PaperAirplaneIcon, LayersIcon, UsersIcon, DatabaseIcon, CodeIcon, CubeIcon, SearchIcon, ExpandAllIcon, CollapseAllIcon, BookOpenIcon } from '../icons';
import { LoadingSpinner } from '../Shared';
import { v4 as uuidv4 } from 'uuid';
import { safeStringify, extractErrorMessage } from '../../utils/formatters';
// @ts-ignore
import { marked } from 'marked';

interface AiChatBubbleProps {
    projects: Project[];
    lists: ProjectList[];
    repoListMembership: Record<string, string[]>;
    onCreateList: (name: string, color: string) => Promise<ProjectList>;
    onAddRepoToList: (projectId: string, listId: string) => Promise<void>;
    onBatchAddRepoToList: (projectIds: string[], listId: string) => Promise<void>;
    githubToken: string;
    githubApiUrl: string;
}

const AiChatBubble: React.FC<AiChatBubbleProps> = ({ 
    projects, lists, repoListMembership, onCreateList, onAddRepoToList, onBatchAddRepoToList, githubToken, githubApiUrl
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    };

    useEffect(scrollToBottom, [messages, isExpanded]);

    const handleToggle = () => {
        setIsOpen(!isOpen);
        if (isOpen) {
            setMessages([]);
            setInput('');
            setIsLoading(false);
            setIsExpanded(false);
        } else {
            setMessages([{ id: uuidv4(), role: 'assistant', content: "Hello! I'm your **Project Architect**. I can analyze entire lists of repositories, inspect symbol trees, or help organize your projects. How can I help?"}]);
        }
    }

    const processToolCalls = async (toolCalls: any[]): Promise<ChatMessage[]> => {
        const responses: ChatMessage[] = [];
        let updatedProjectLists = [...lists];

        for (const toolCall of toolCalls) {
            let result = { success: false, details: 'Unknown function or error.' };

            try {
                if (toolCall.name === 'create_list') {
                    const { listName } = toolCall.args;
                    if (updatedProjectLists.some(l => l.name.toLowerCase() === listName.toLowerCase())) {
                        result = { success: false, details: `List "${listName}" already exists.` };
                    } else {
                        const randomHue = Math.floor(Math.random() * 360);
                        const color = `hsl(${randomHue}, 80%, 60%)`;
                        const newList = await onCreateList(listName, color);
                        updatedProjectLists.push(newList);
                        result = { success: true, details: `List "${listName}" created successfully.` };
                    }
                } 
                else if (toolCall.name === 'list_projects') {
                    // Optimized for large catalogs
                    const TOTAL_COUNT = projects.length;
                    const SHOW_FULL_METADATA_LIMIT = 50;
                    const SHOW_NAMES_ONLY_LIMIT = 2000;

                    if (TOTAL_COUNT <= SHOW_FULL_METADATA_LIMIT) {
                        const list = projects.map(p => ({
                            id: p.id,
                            name: p.name,
                            description: p.description ? p.description.substring(0, 100) : "No description",
                            language: p.githubMetadata?.language || "Unknown"
                        }));
                        result = { success: true, details: safeStringify(list) };
                    } else {
                        // Return lightweight list for larger catalogs
                        const list = projects.slice(0, SHOW_NAMES_ONLY_LIMIT).map(p => ({
                            id: p.id,
                            name: p.name
                        }));
                        const extra = projects.length > SHOW_NAMES_ONLY_LIMIT ? `... and ${projects.length - SHOW_NAMES_ONLY_LIMIT} more.` : '';
                        result = { success: true, details: `(Showing concise list of ${list.length} projects. Use 'search_catalog' for details on specific sets)\n${safeStringify(list)}${extra}` };
                    }
                }
                else if (toolCall.name === 'search_catalog') {
                    const { query } = toolCall.args;
                    if (!query) {
                        result = { success: false, details: "Query parameter required." };
                    } else {
                        const lowerQuery = query.toLowerCase();
                        // Enhanced client-side search including embeddingText and techStack
                        const matches = projects.filter(p => {
                            const inName = p.name.toLowerCase().includes(lowerQuery);
                            const inDesc = p.description?.toLowerCase().includes(lowerQuery) || false;
                            const inLang = p.githubMetadata?.language?.toLowerCase().includes(lowerQuery) || false;
                            const inTopics = p.githubMetadata?.topics?.some(t => t.toLowerCase().includes(lowerQuery)) || false;
                            const inAiTags = p.aiTags?.some(t => t.toLowerCase().includes(lowerQuery)) || false;
                            // Search in deep analysis context if available
                            const inEmbedding = p.embeddingText?.toLowerCase().includes(lowerQuery) || false;
                            const inTechStack = JSON.stringify(p.techStack || {}).toLowerCase().includes(lowerQuery);
                            
                            return inName || inDesc || inLang || inTopics || inAiTags || inEmbedding || inTechStack;
                        });

                        const LIMIT = 500; 
                        
                        // Dynamically adjust output verbosity based on count
                        let details = "";
                        if (matches.length > 200) {
                             const simplifiedMatches = matches.slice(0, LIMIT).map(p => ({ id: p.id, name: p.name }));
                             details = safeStringify(simplifiedMatches);
                        } else {
                             const simplifiedMatches = matches.slice(0, LIMIT).map(p => ({
                                id: p.id,
                                name: p.name,
                                desc: p.description ? p.description.substring(0, 80) : "",
                                lang: p.githubMetadata?.language,
                                topics: p.githubMetadata?.topics?.slice(0, 5)
                            }));
                            details = safeStringify(simplifiedMatches);
                        }
                        
                        const extraMsg = matches.length > LIMIT ? ` (Showing top ${LIMIT} of ${matches.length} results)` : '';
                        result = { 
                            success: true, 
                            details: `Found ${matches.length} projects matching "${query}"${extraMsg}:\n${details}` 
                        };
                    }
                }
                else if (toolCall.name === 'search_all_code') {
                    const { query } = toolCall.args;
                    if (!query) {
                        result = { success: false, details: "Query parameter required." };
                    } else if (!githubToken) {
                        result = { success: false, details: "GitHub token required for code search." };
                    } else {
                        try {
                            const searchResults = await searchCodeGlobally(githubApiUrl, githubToken, query, projects);
                            // Process results to be LLM friendly
                            const snippets = searchResults.slice(0, 20).map((item: any) => ({
                                repo: item.repository.full_name,
                                file: item.path,
                                url: item.html_url
                            }));
                            
                            const count = searchResults.length;
                            const extra = count > 20 ? ` (and ${count - 20} more)` : '';
                            
                            if (count === 0) {
                                result = { success: true, details: `No code results found for "${query}".` };
                            } else {
                                result = { success: true, details: `Found ${count} code occurrences for "${query}"${extra}:\n${safeStringify(snippets)}` };
                            }
                        } catch (e: any) {
                            result = { success: false, details: `Code search failed: ${extractErrorMessage(e)}` };
                        }
                    }
                }
                else if (toolCall.name === 'search_knowledge_base') {
                    const { query, projectIds } = toolCall.args;
                    if (!query) {
                        result = { success: false, details: "Query parameter required." };
                    } else {
                        try {
                            // 1. Generate embedding for the natural language query
                            const queryEmbedding = await generateEmbedding(query);
                            
                            if (!queryEmbedding) {
                                result = { success: false, details: "Failed to generate embedding for query." };
                            } else {
                                // 2. Search database
                                const matches = await supabaseService.searchCodeChunks(queryEmbedding, 0.5, 10, projectIds);
                                
                                if (matches.length === 0) {
                                    result = { success: true, details: "No relevant code segments found in the knowledge base." };
                                } else {
                                    // 3. Format results for LLM
                                    const contextSnippets = matches.map(m => {
                                        // Need to map numeric ID back to project name if possible
                                        const proj = projects.find(p => {
                                            const idStr = String(p.id).replace('github-', '');
                                            return idStr === String(m.project_id);
                                        });
                                        const projName = proj ? proj.name : `Project #${m.project_id}`;
                                        return `Project: ${projName}\nFile: ${m.file_path}\nMatch Score: ${(m.similarity * 100).toFixed(1)}%\nCode:\n${m.content}`;
                                    }).join('\n\n---\n\n');
                                    
                                    result = { success: true, details: `Found relevant code:\n${contextSnippets}` };
                                }
                            }
                        } catch (e: any) {
                            result = { success: false, details: `Semantic search failed: ${extractErrorMessage(e)}` };
                        }
                    }
                }
                else if (toolCall.name === 'get_project_overview') {
                    const { projectId } = toolCall.args;
                    const project = projects.find(p => p.id === projectId);
                    if (project) {
                        // Fetch deep context from DB to provide enriched data
                        let context = null;
                        try {
                             context = await supabaseService.getContext(project.githubMetadata?.fullName || project.name);
                        } catch (e) {}

                        result = { 
                            success: true, 
                            details: safeStringify({
                                name: project.name,
                                description: project.description,
                                language: project.githubMetadata?.language,
                                stats: {
                                    loc: project.totalLinesOfCode,
                                    files: project.fileCount,
                                    lastUpdated: project.githubMetadata?.updatedAt,
                                    integrity: project.githubMetadata?.integrityStatus
                                },
                                entrypoints: project.entrypoints,
                                aiSummary: context?.description || project.githubMetadata?.geminiSummary,
                                techStack: context?.categories,
                                detectedVariables: context?.used_variables
                            })
                        };
                    } else {
                        result = { success: false, details: "Project not found." };
                    }
                }
                else if (toolCall.name === 'get_project_symbols') {
                    const { projectId } = toolCall.args;
                    const project = projects.find(p => p.id === projectId);
                    if (project) {
                        let symbols = project.symbolIndex || [];
                        // Fallback to fetching if not in memory (light object)
                        if (symbols.length === 0) {
                            symbols = await supabaseService.getProjectSymbols(projectId);
                        }
                        
                        // Limit response size to prevent token overflow, prioritizing high-level symbols
                        const limitedSymbols = symbols
                            .filter(s => s.type === 'class' || s.type === 'function' || s.type === 'interface')
                            .slice(0, 100)
                            .map(s => ({ name: s.name, type: s.type, file: s.file, details: s.details }));

                        result = { 
                            success: true, 
                            details: limitedSymbols.length > 0 ? safeStringify(limitedSymbols) : "No symbols indexed. Re-indexing might be required."
                        };
                    } else {
                        result = { success: false, details: "Project not found." };
                    }
                }
                else if (toolCall.name === 'get_project_modules') {
                    const { projectId } = toolCall.args;
                    const project = projects.find(p => p.id === projectId);
                    if (project) {
                        // Modules are usually on the object, or fetchable
                        let modules = project.moduleFiles || [];
                        if (modules.length === 0) {
                             const full = await supabaseService.getProjectFull(projectId);
                             modules = full?.moduleFiles || [];
                        }
                        result = { 
                            success: true, 
                            details: safeStringify(modules.map(m => ({ name: m.name, type: m.type, dependencies: m.dependencies })))
                        };
                    } else {
                        result = { success: false, details: "Project not found." };
                    }
                }
                else if (toolCall.name === 'read_file_content') {
                    const { projectId, filePath } = toolCall.args;
                    const project = projects.find(p => p.id === projectId);
                    if (!project || !project.githubMetadata) {
                        result = { success: false, details: "Project not found." };
                    } else {
                        const contents = await fetchFilesContent(githubApiUrl, project.githubMetadata.owner.login, project.name, githubToken, [filePath]);
                        if (contents && contents.length > 0) {
                            result = { success: true, details: contents[0].content.substring(0, 15000) };
                        } else {
                            result = { success: false, details: "File empty or missing." };
                        }
                    }
                } 
                else if (toolCall.name === 'run_swarm_analysis') {
                    const { projectIds, analysisPrompt, targetFile, contextScheme } = toolCall.args;
                    const tasks = projectIds.map((pid: string) => ({ projectId: pid, prompt: analysisPrompt, targetFile, contextScheme }));
                    
                    const swarmResults = await runSwarmAnalysis(tasks, projects, async (pid, path) => {
                        const p = projects.find(proj => proj.id === pid);
                        if (!p || !p.githubMetadata) return null;
                        const res = await fetchFilesContent(githubApiUrl, p.githubMetadata.owner.login, p.name, githubToken, [path]);
                        return res[0]?.content || null;
                    });

                    const formattedResults = swarmResults.map(r => `**${r.projectName}**\n${r.error ? `Error: ${r.error}` : r.result}`).join('\n\n');
                    result = {
                        success: true,
                        details: formattedResults
                    };
                }
            } catch (e: any) {
                result = { success: false, details: `Execution error: ${extractErrorMessage(e)}` };
            }

            responses.push({
                id: uuidv4(),
                role: 'tool',
                content: safeStringify(result),
                toolCallId: toolCall.id,
                toolCalls: [{
                    name: toolCall.name,
                    args: toolCall.args
                }]
            });
        }
        return responses;
    };

    const handleSendMessage = async () => {
        if (!input.trim() || isLoading) return;
        
        const userMsg: ChatMessage = { id: uuidv4(), role: 'user', content: input };
        const newMessages = [...messages, userMsg];
        setMessages(newMessages);
        setInput('');
        setIsLoading(true);

        try {
            const response = await getAiChatResponse(newMessages, projects, lists, repoListMembership);
            let aiMsg: ChatMessage = { id: uuidv4(), role: 'assistant', content: response.text || '' };
            
            if (response.functionCalls && response.functionCalls.length > 0) {
                 aiMsg.toolCalls = response.functionCalls;
                 const msgsWithToolCall = [...newMessages, aiMsg];
                 setMessages(msgsWithToolCall);

                 const toolResponses = await processToolCalls(response.functionCalls);
                 const msgsWithToolResponses = [...msgsWithToolCall, ...toolResponses];
                 setMessages(msgsWithToolResponses);

                 const followUpResponse = await getAiChatResponse(msgsWithToolResponses, projects, lists, repoListMembership);
                 const finalAiMsg: ChatMessage = { id: uuidv4(), role: 'assistant', content: followUpResponse.text || "Consolidated findings above." };
                 setMessages(prev => [...prev, finalAiMsg]);

            } else {
                 setMessages(prev => [...prev, aiMsg]);
            }
        } catch (error: any) {
            setMessages(prev => [...prev, { id: uuidv4(), role: 'system', content: `Error: ${error.message}` }]);
        } finally {
            setIsLoading(false);
        }
    };

    // Calculate dimensions based on expanded state
    // Normal: w-96 (24rem, ~384px), h-[600px]
    // Expanded: w-[800px] h-[700px] centered or max allowed by viewport
    const containerClasses = isExpanded
        ? "fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[90vw] max-w-[1000px] h-[85vh] z-50 rounded-2xl shadow-2xl flex flex-col overflow-hidden bg-secondary border border-border-color animate-fade-in-up"
        : "fixed bottom-24 right-6 w-96 h-[600px] max-h-[80vh] z-40 rounded-2xl shadow-2xl flex flex-col overflow-hidden bg-secondary border border-border-color animate-fade-in-up";

    return (
        <>
            {!isExpanded && (
                <button 
                    onClick={handleToggle}
                    className={`fixed bottom-6 right-6 z-50 p-4 rounded-full shadow-xl transition-all duration-300 hover:scale-110 flex items-center justify-center ${isOpen ? 'bg-secondary text-text-primary rotate-90' : 'bg-accent text-white'}`}
                    aria-label="Toggle AI Assistant"
                >
                    {isOpen ? <XIcon className="w-6 h-6" /> : <SparklesIcon className="w-6 h-6" />}
                </button>
            )}

            {isOpen && (
                <div className={containerClasses}>
                    <div className="p-4 border-b border-border-color bg-tertiary flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-2">
                            <SparklesIcon className="w-5 h-5 text-accent" />
                            <h3 className="font-bold text-text-primary">Architect</h3>
                        </div>
                        <div className="flex items-center gap-2">
                             <div className="flex items-center gap-1 mr-2">
                                 <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
                                 <span className="text-[10px] text-text-secondary uppercase font-bold tracking-widest">Active</span>
                             </div>
                             <button onClick={() => setIsExpanded(!isExpanded)} className="p-1 rounded hover:bg-primary text-text-secondary hover:text-text-primary transition-colors" title={isExpanded ? "Collapse" : "Expand"}>
                                 {isExpanded ? <CollapseAllIcon className="w-4 h-4" /> : <ExpandAllIcon className="w-4 h-4" />}
                             </button>
                             {isExpanded && (
                                <button onClick={handleToggle} className="p-1 rounded hover:bg-primary text-text-secondary hover:text-text-primary transition-colors">
                                    <XIcon className="w-4 h-4" />
                                </button>
                             )}
                        </div>
                    </div>
                    
                    <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-primary/50 custom-scrollbar">
                        {messages.map((msg) => (
                            <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                {msg.role !== 'tool' && (
                                    <div className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm shadow-sm transition-all ${
                                        msg.role === 'user' ? 'bg-accent text-white rounded-tr-none' : 
                                        msg.role === 'system' ? 'bg-danger/10 text-danger border border-danger/20' :
                                        'bg-tertiary text-text-primary border border-border-color rounded-tl-none'
                                    }`}>
                                        {msg.content ? (
                                             <div className="prose prose-invert max-w-none text-xs leading-relaxed" dangerouslySetInnerHTML={{ __html: marked.parse(msg.content) as string }} />
                                        ) : msg.toolCalls ? (
                                            <div className="flex flex-col gap-2">
                                                <div className="flex items-center gap-2 text-accent font-bold text-[10px] uppercase tracking-wider">
                                                    <LayersIcon className="w-3 h-3" /> Processing Request
                                                </div>
                                                {msg.toolCalls.map((tc: any, i: number) => (
                                                    <div key={i} className="bg-primary/50 p-2 rounded border border-white/5 font-mono text-[9px] text-text-secondary flex flex-col gap-1">
                                                        <span className="text-accent flex items-center gap-1">
                                                            {tc.name === 'get_project_symbols' && <CodeIcon className="w-2.5 h-2.5" />}
                                                            {tc.name === 'get_project_modules' && <CubeIcon className="w-2.5 h-2.5" />}
                                                            {tc.name === 'get_project_overview' && <DatabaseIcon className="w-2.5 h-2.5" />}
                                                            {tc.name === 'search_catalog' && <SearchIcon className="w-2.5 h-2.5" />}
                                                            {tc.name === 'search_all_code' && <CodeIcon className="w-2.5 h-2.5" />}
                                                            {tc.name === 'search_knowledge_base' && <BookOpenIcon className="w-2.5 h-2.5" />}
                                                            &gt; {tc.name}
                                                        </span>
                                                        {tc.name === 'run_swarm_analysis' && (
                                                            <div className="flex flex-col gap-0.5 opacity-80">
                                                                <span className="flex items-center gap-1"><UsersIcon className="w-2.5 h-2.5" /> Deploying {tc.args.projectIds?.length || 0} sub-agents</span>
                                                                <span className="italic">Query: {tc.args.analysisPrompt}</span>
                                                            </div>
                                                        )}
                                                        {tc.name === 'search_catalog' && <span className="opacity-70">Query: "{tc.args.query}"</span>}
                                                        {tc.name === 'search_all_code' && <span className="opacity-70">Query: "{tc.args.query}"</span>}
                                                        {tc.name === 'search_knowledge_base' && <span className="opacity-70">Query: "{tc.args.query}"</span>}
                                                        {tc.name === 'get_project_symbols' && <span className="opacity-70">Target: {tc.args.projectId}</span>}
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}
                                    </div>
                                )}
                            </div>
                        ))}
                        {isLoading && messages[messages.length-1]?.role === 'user' && (
                             <div className="flex justify-start">
                                 <div className="bg-tertiary text-text-secondary rounded-2xl rounded-tl-none px-4 py-3 text-xs border border-border-color flex items-center gap-2">
                                     <LoadingSpinner className="w-4 h-4" /> 
                                     <span className="animate-pulse">Thinking...</span>
                                 </div>
                             </div>
                        )}
                        <div ref={messagesEndRef} />
                    </div>

                    <div className="p-4 bg-tertiary border-t border-border-color shrink-0">
                        <div className="relative">
                            <input
                                type="text"
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                                placeholder="e.g. Audit all apps for auth methods"
                                className="w-full bg-primary border border-border-color rounded-full pl-4 pr-12 py-3 text-xs focus:outline-none focus:border-accent shadow-inner text-text-primary placeholder:text-text-secondary/50"
                                autoFocus
                            />
                            <button 
                                onClick={handleSendMessage}
                                disabled={!input.trim() || isLoading}
                                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-accent text-white rounded-full hover:bg-accent/80 disabled:opacity-50 transition-colors"
                            >
                                <PaperAirplaneIcon className="w-3.5 h-3.5" />
                            </button>
                        </div>
                        <div className="flex justify-center mt-2">
                             <span className="text-[9px] text-text-secondary/50 uppercase tracking-tighter">Powered by Multi-Agent Swarm Intelligence</span>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default AiChatBubble;
