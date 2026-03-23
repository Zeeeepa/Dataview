
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import ProjectsView from './components/projects/ProjectsView';
import SearchView from './components/search/SearchView';
import { useLocalStorage } from './hooks/useLocalStorage';
import { Project, SearchHistoryItem, SearchParams, ProjectList, ProjectSyncSettings, SavedUser, SearchGithubRepo, QueueItem, IndexingMode, ModuleInfo, CodeSymbol, AutomationJob, CodeChunk } from './types';
import { GithubApiError, fetchFileTree, getRepoDetails, fetchUserFollowing, getCommitsDifference, fetchAllUserRepos, fetchFilesContent, fetchCodeFrequency, fetchBatchFileContentGraphQL, syncForkRepo } from './services/githubService';
import { supabaseService } from './services/supabaseService';
import { GlobalSearchBar } from './components/search/SearchComponents';
import { ApiStatus, LoadingSpinner, ProgressBar, JobBadge } from './components/Shared';
import { SettingsButton, SettingsModal } from './components/settings/SettingsSystem';
import { ManageListsModal } from './components/projects/ProjectModals';
import { GITHUB_TOKEN } from '../variables';
import { SupabaseStatus, SupabaseModal } from './components/supabase/SupabaseComponents';
import AiChatBubble from './components/projects/AiChatBubble';
import { useToast } from './hooks/useToast';
import { GitIcon, SyncIcon } from './components/icons';
import { treeSitterService } from './services/treeSitterService';
import { extractErrorMessage, chunkText } from './utils/formatters';
import { v4 as uuidv4 } from 'uuid';
import { performDeepCodeAnalysis, generateEmbedding } from './services/geminiService';
import { ParticlesBackground } from './components/ParticlesBackground';
import { calculateExactForkStats } from './utils/forkStats';
import { computeTotalLinesOfCode, estimateLOCFromTree } from './utils/locCalculator';

const GITHUB_API_URL = 'https://api.github.com';
const MAX_CONCURRENT_JOBS = 5; 

const App: React.FC = () => {
    const [githubToken, setGithubToken] = useLocalStorage<string>('github_token', GITHUB_TOKEN || '');
    const [projects, setProjects] = useState<Project[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [pageError, setPageError] = useState<string | null>(null);
    const [currentView, setCurrentView] = useState<'git' | 'search'>('git');
    const [activeGitSubTab, setActiveGitSubTab] = useState('projects');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchHistory, setSearchHistory] = useLocalStorage<SearchHistoryItem[]>('search_history', []);
    const [autoSyncOnLoad, setAutoSyncOnLoad] = useLocalStorage<boolean>('autoSyncOnLoad', true);
    const [autoSyncForksHourly, setAutoSyncForksHourly] = useLocalStorage<boolean>('autoSyncForksHourly', true);
    const [lists, setLists] = useState<ProjectList[]>([]);
    const [repoListMembership, setRepoListMembership] = useState<Record<string, string[]>>({});
    const [activeListId, setActiveListId] = useState('all');
    const [isManageListsModalOpen, setIsManageListsModalOpen] = useState(false);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
    const [savedUsers, setSavedUsers] = useState<SavedUser[]>([]);
    const [selectedGitUser, setSelectedGitUser] = useState<string | null>(null);
    const [isSyncingFollowing, setIsSyncingFollowing] = useState(false);
    
    const [activeSource, setActiveSource] = useState<string>('github');
    const [indexingQueue, setIndexingQueue] = useState<QueueItem[]>([]);
    const [activeJobIds, setActiveJobIds] = useState<Set<string>>(new Set());
    const [completedProjectIds, setCompletedProjectIds] = useState<Set<string>>(new Set());
    const [totalProjectsQueued, setTotalProjectsQueued] = useState(0);

    const [rateLimitPause, setRateLimitPause] = useState<{until: number, message: string} | null>(null);
    const [checkingForkStatus, setCheckingForkStatus] = useState<Set<string>>(new Set());
    const { addToast } = useToast();
    const [isSchemaSynced, setIsSchemaSynced] = useState<boolean | null>(null);
    const [filters, setFilters] = useState<Omit<SearchParams, 'query' | 'githubToken'>>({
        searchType: 'trending', source: ['github'], sort: 'stars', language: '', limit: 100, startDate: '', endDate: '', topics: '', license: '', minForks: 0, minStars: 0, trendingDateRange: 'month',
    });
    const [apiStatus, setApiStatus] = useState({
        core: { limit: null, remaining: null, reset: null },
        search: { limit: null, remaining: null, reset: null },
    });

    // Sync activeSource with search filters
    useEffect(() => {
        setFilters(prev => ({ ...prev, source: [activeSource] }));
    }, [activeSource]);

    const listCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        Object.values(repoListMembership).forEach((listIds: string[]) => {
            if (listIds) listIds.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
        });
        return counts;
    }, [repoListMembership]);

    useEffect(() => { treeSitterService.init(); }, []);

    useEffect(() => {
        const init = async () => {
            setIsLoading(true);
            try {
                try {
                    const validationResults = await supabaseService.validateSchema();
                    const hasError = validationResults.some(r => r.status === 'error');
                    setIsSchemaSynced(!hasError);
                } catch (e) { setIsSchemaSynced(false); }

                const [projectsRes, listsRes, membershipRes, usersRes] = await Promise.allSettled([
                    supabaseService.getProjects(), supabaseService.getLists(), supabaseService.getRepoListMembership(), supabaseService.getSavedUsers()
                ]);

                if (projectsRes.status === 'fulfilled') setProjects(projectsRes.value);
                else setPageError(supabaseService.getDisplayError(projectsRes.reason));
                if (listsRes.status === 'fulfilled') setLists(listsRes.value);
                if (membershipRes.status === 'fulfilled') setRepoListMembership(membershipRes.value);
                if (usersRes.status === 'fulfilled') setSavedUsers(usersRes.value);
            } catch (error: any) { setPageError("Application failed to initialize."); } finally { setIsLoading(false); }
        };
        init();
    }, []);

    useEffect(() => {
        const processAutomationQueue = async () => {
            try {
                const pendingJobs = await supabaseService.getPendingJobs();
                if (pendingJobs.length > 0) {
                    const newQueueItems: QueueItem[] = [];
                    for (const job of pendingJobs) {
                        await supabaseService.updateJobStatus(job.id, 'processing');
                        let mode: IndexingMode = 'basic';
                        if (job.actionType === 'deep_analysis') mode = 'enhanced';
                        if (job.actionType === 'sync_fork') mode = 'fork_sync';
                        newQueueItems.push({ id: job.projectId, mode });
                    }
                    if (newQueueItems.length > 0) {
                        setIndexingQueue(prev => {
                            const existingIds = new Set(prev.map(i => i.id));
                            const uniqueNew = newQueueItems.filter(i => !existingIds.has(i.id));
                            if (uniqueNew.length > 0) {
                                setTotalProjectsQueued(t => t + uniqueNew.length);
                                return [...prev, ...uniqueNew];
                            }
                            return prev;
                        });
                    }
                }
            } catch (e) { console.error("Queue Processor Error", e); }
        };
        const interval = setInterval(processAutomationQueue, 10000);
        return () => clearInterval(interval);
    }, []);

    const handleUpdateProject = useCallback(async (projectId: string, updates: Partial<Project>) => {
        setProjects(prev => prev.map(p => p.id === projectId ? { ...p, ...updates } : p));
        const currentProject = projects.find(p => p.id === projectId);
        if(currentProject) await supabaseService.saveProject({ ...currentProject, ...updates });
    }, [projects]);

    const fetchForkSyncStatus = useCallback(async (project: Project): Promise<Project> => {
        if (!githubToken || !project.githubMetadata || !project.githubMetadata.isFork) return project;
        try {
            const diff = await getCommitsDifference(GITHUB_API_URL, project.githubMetadata.owner.login, project.name, githubToken);
            const parentInfo = diff.parent || project.githubMetadata.parent;
            const parentOwner = parentInfo?.owner.login || '';
            const parentFullName = parentInfo?.full_name || '';
            const parentName = parentFullName.split('/')[1] || project.name;
            let monthlyStats = null;
            if (parentOwner && parentOwner !== 'unknown') {
                monthlyStats = await calculateExactForkStats(diff, githubToken, GITHUB_API_URL, parentOwner, parentName);
            }
            const totalUpstreamAdditions = diff.changedFiles.reduce((sum, file) => sum + (file.additions || 0), 0);
            const totalUpstreamDeletions = diff.changedFiles.reduce((sum, file) => sum + (file.deletions || 0), 0);
            const updatedParent = parentInfo ? { full_name: parentInfo.full_name, html_url: parentInfo.html_url, owner: parentInfo.owner } : project.githubMetadata.parent;
            return {
                ...project,
                githubMetadata: {
                    ...project.githubMetadata,
                    parent: updatedParent,
                    syncInfo: {
                        needsSync: diff.behindBy > 0,
                        behindBy: diff.behindBy,
                        aheadBy: diff.aheadBy,
                        parentRepo: parentFullName,
                        parentUrl: updatedParent?.html_url || '',
                        lastChecked: new Date().toISOString(),
                        status: 'ok',
                        parentOpenIssuesCount: diff.parentOpenIssuesCount
                    },
                    forkDiffDetails: diff,
                    forkUpstreamAdditions: totalUpstreamAdditions,
                    forkUpstreamDeletions: totalUpstreamDeletions,
                    forkMonthlyNetChange: monthlyStats?.netChange || 0,
                    forkMonthlyAdditions: monthlyStats?.additions || 0,
                    forkMonthlyDeletions: monthlyStats?.deletions || 0,
                    forkMonthlyCommitCount: monthlyStats?.commitCount || 0,
                    forkMonthlyStatsUpdatedAt: monthlyStats?.updatedAt || new Date().toISOString()
                }
            };
        } catch (error) {
             return { ...project, githubMetadata: { ...project.githubMetadata, syncInfo: { ...project.githubMetadata.syncInfo!, status: 'error', lastChecked: new Date().toISOString() } } };
        }
    }, [githubToken]);

    const handleSyncRepositories = useCallback(async (): Promise<Project[]> => {
        if (!githubToken) return [];
        addToast("Syncing repositories from GitHub...", 'info');
        try {
            const githubRepos = await fetchAllUserRepos(GITHUB_API_URL, githubToken);
            const existingMap = new Map<number, Project>();
            projects.forEach(p => { if (p.githubMetadata?.repoId) existingMap.set(p.githubMetadata.repoId, p); });
            const allProjectsToSave: Project[] = [];
            const newProjects: Project[] = [];
            for (const repo of githubRepos) {
                const existing = existingMap.get(repo.id);
                if (existing && existing.githubMetadata) {
                    const updated: Project = {
                        ...existing,
                        githubMetadata: {
                            ...existing.githubMetadata,
                            name: repo.name, fullName: repo.full_name, htmlUrl: repo.html_url, description: repo.description,
                            stars: repo.stargazers_count, forks: repo.forks_count, openIssues: repo.open_issues_count,
                            pushedAt: repo.pushed_at, updatedAt: repo.updated_at, size: repo.size,
                            topics: repo.topics || [], language: repo.language, license: repo.license?.name || null,
                            defaultBranch: repo.default_branch, isPrivate: repo.private
                        }
                    };
                    allProjectsToSave.push(updated);
                } else {
                    const newProject: Project = {
                        id: `github-${repo.id}`, name: repo.name, description: repo.description, type: 'github', addedAt: new Date().toISOString(),
                        githubMetadata: {
                            repoId: repo.id, fullName: repo.full_name, htmlUrl: repo.html_url, owner: repo.owner, 
                            language: repo.language, stars: repo.stargazers_count, forks: repo.forks_count, 
                            openIssues: repo.open_issues_count, isFork: repo.fork, isPrivate: repo.private, 
                            license: repo.license?.name || null, defaultBranch: repo.default_branch, 
                            createdAt: repo.created_at, updatedAt: repo.updated_at, pushedAt: repo.pushed_at, 
                            size: repo.size, topics: repo.topics || [], analysis_status: 'queued', 
                            fileTreeStatus: 'unindexed', parent: repo.parent, integrityStatus: 'unknown' 
                        },
                        syncSettings: { autoSyncEnabled: true }, fileCount: 0
                    };
                    newProjects.push(newProject);
                    allProjectsToSave.push(newProject);
                }
            }
            if (allProjectsToSave.length > 0) {
                await supabaseService.saveAllProjects(allProjectsToSave);
                setProjects(prev => {
                    const next = [...prev];
                    allProjectsToSave.forEach(updated => {
                        const idx = next.findIndex(p => p.id === updated.id);
                        if (idx >= 0) next[idx] = updated;
                        else next.push(updated);
                    });
                    return next;
                });
                if (newProjects.length > 0) {
                    addToast(`Added ${newProjects.length} new repos.`, 'success');
                    const queueItems: QueueItem[] = newProjects.map(p => ({ id: p.id, mode: 'basic' }));
                    setIndexingQueue(prev => [...prev, ...queueItems]);
                    setTotalProjectsQueued(prev => prev + queueItems.length);
                }
            }
            return newProjects;
        } catch (error) { return []; }
    }, [githubToken, projects, addToast]);

    const processQueueItem = useCallback(async (item: QueueItem) => {
        const { id, mode } = item;
        const project = projects.find(p => p.id === id);
        if (!project || !project.githubMetadata || !githubToken) return;
        try {
            setProjects(prev => prev.map(p => p.id === id && p.githubMetadata ? { ...p, githubMetadata: { ...p.githubMetadata, analysis_status: 'indexing' } } : p));
            const { tree, flatTree, sha } = await fetchFileTree(GITHUB_API_URL, project.githubMetadata.owner.login, project.name, project.githubMetadata.defaultBranch, githubToken);
            
            // Identifying all manifests for monorepo detection
            const manifestTypes = [
                { pattern: 'package.json', type: 'npm' },
                { pattern: 'go.mod', type: 'go' },
                { pattern: 'Cargo.toml', type: 'cargo' },
                { pattern: 'requirements.txt', type: 'pip' }
            ];

            const moduleNodes = flatTree.filter((f: any) => manifestTypes.some(m => f.path.endsWith(m.pattern)));
            // FIX: Explicitly type modulePaths as string[] to satisfy the compiler
            const modulePaths: string[] = moduleNodes.map((f: any) => f.path as string);
            
            const importantFiles = flatTree.filter((f: any) => f.path.match(/\.(ts|js|py|go|rs|java|c|cpp|h)$/i) && f.size < 120000).slice(0, 20);
            const filesToFetchGraphQL = [...new Set(importantFiles.map((f: any) => f.path as string))].slice(0, 50);
            
            let allSymbols: CodeSymbol[] = [];
            const codeFileContents: Record<string, string> = {}; 
            const moduleContentMap: Record<string, string> = {};
            
            if (modulePaths.length > 0) {
                try {
                    const moduleContents = await fetchFilesContent(GITHUB_API_URL, project.githubMetadata.owner.login, project.name, githubToken, modulePaths);
                    moduleContents.forEach(({ path, content }) => { moduleContentMap[path] = content; });
                } catch (e) {}
            }
            if (filesToFetchGraphQL.length > 0) {
                try {
                    const contents = await fetchBatchFileContentGraphQL(GITHUB_API_URL, project.githubMetadata.owner.login, project.name, githubToken, filesToFetchGraphQL);
                    for (const { path, content } of contents) {
                        codeFileContents[path] = content.substring(0, 15000); 
                        allSymbols = [...allSymbols, ...(await treeSitterService.parseFile(path, content))];
                    }
                } catch(e) {}
            }

            const parsedModules: ModuleInfo[] = modulePaths.map((path: string) => {
                const fileName = path.split('/').pop() || '';
                const manifest = manifestTypes.find(m => fileName === m.pattern);
                let type = manifest?.type || 'unknown';
                
                // Better name inference for monorepo packages
                const dirParts = path.split('/');
                let name = (dirParts.length > 1 ? dirParts.slice(-2, -1)[0] : project.name) || 'Root';
                if (path === fileName) name = project.name; // Top-level manifest

                let description = '';
                let dependencies: string[] = [];
                const content = moduleContentMap[path] || '';
                
                if (type === 'npm' && content) {
                    try {
                        const json = JSON.parse(content);
                        if (json.name) name = json.name;
                        if (json.description) description = json.description;
                        dependencies = [...Object.keys(json.dependencies || {}), ...Object.keys(json.devDependencies || {})];
                    } catch (e) {}
                } else if (type === 'go' && content) {
                    const modMatch = content.match(/^module\s+(.+)$/m);
                    if (modMatch) name = modMatch[1];
                } else if (type === 'cargo' && content) {
                    const nameMatch = content.match(/name\s*=\s*"(.*?)"/);
                    if (nameMatch) name = nameMatch[1];
                }
                
                return { path, name, type, description, dependencies, fileCount: 0, loc: 0 };
            });
            
            // ANALYSIS UPGRADE: Analyze Gaps - Ensure a "Project Root" module exists for files not in a defined module subdirectory
            const rootManifestExists = parsedModules.some(m => !m.path.includes('/'));
            if (!rootManifestExists) {
                parsedModules.unshift({ 
                    path: 'Project Root', 
                    name: project.name, 
                    type: 'internal', 
                    description: 'Base directory of the repository', 
                    dependencies: [], 
                    fileCount: 0, 
                    loc: 0 
                });
            }

            // ANALYSIS UPGRADE: Accurate File/LOC Attribution for Monorepos
            // Sort modules by path length (descending) so files match the deepst (nested) module first
            const sortedModulesByDepth = [...parsedModules].sort((a, b) => {
                if (a.path === 'Project Root') return 1;
                if (b.path === 'Project Root') return -1;
                return b.path.split('/').length - a.path.split('/').length;
            });

            flatTree.forEach((file: any) => {
                if (file.type !== 'blob') return;
                
                const bestMod = sortedModulesByDepth.find(m => {
                    if (m.path === 'Project Root') return true; // Final fallback
                    const modDir = m.path.substring(0, m.path.lastIndexOf('/') + 1);
                    return file.path.startsWith(modDir);
                });
                
                if (bestMod) {
                    bestMod.fileCount = (bestMod.fileCount || 0) + 1;
                    // Improved LOC heuristic per file
                    bestMod.loc = (bestMod.loc || 0) + Math.floor((file.size || 0) / 38);
                }
            });

            const totalLinesOfCode = await computeTotalLinesOfCode(GITHUB_API_URL, project.githubMetadata.owner.login, project.name, githubToken, flatTree);
            
            let updatedProject: Project = {
                ...project, fileTree: tree, fileCount: flatTree.length, moduleCount: parsedModules.length, moduleFiles: parsedModules, 
                totalLinesOfCode, symbolIndex: allSymbols, entrypoints: flatTree.filter((f: any) => f.path.match(/^(src\/)?(index|main|app)\.(ts|js|go|py)$/i)).map((f: any) => f.path),
                codeFileContents, githubMetadata: { ...project.githubMetadata, fileTreeStatus: 'indexed', analysis_status: mode === 'enhanced' ? 'analyzing' : 'indexed', headSha: sha, integrityStatus: 'ok', lastVerifiedAt: new Date().toISOString() }
            };
            
            await supabaseService.saveProject(updatedProject);
            setProjects(prev => prev.map(p => p.id === id ? updatedProject : p));
        } catch (error: any) {
            setProjects(prev => prev.map(p => p.id === id && p.githubMetadata ? { ...p, githubMetadata: { ...p.githubMetadata, analysis_status: 'error', integrityStatus: 'corrupt' } } : p));
        } finally { setCompletedProjectIds(prev => new Set(prev).add(id)); }
    }, [projects, githubToken, addToast]);

    useEffect(() => {
        if (rateLimitPause && Date.now() < rateLimitPause.until) return;
        if (activeJobIds.size < MAX_CONCURRENT_JOBS && indexingQueue.length > 0) {
            const slots = MAX_CONCURRENT_JOBS - activeJobIds.size;
            const nextBatch = indexingQueue.filter(item => !activeJobIds.has(item.id)).slice(0, slots);
            if (nextBatch.length > 0) {
                setActiveJobIds(prev => { const next = new Set(prev); nextBatch.forEach(i => next.add(i.id)); return next; });
                setIndexingQueue(prev => { const batchIds = new Set(nextBatch.map(i => i.id)); return prev.filter(i => !batchIds.has(i.id)); });
                nextBatch.forEach(async (item) => {
                    await processQueueItem(item);
                    setActiveJobIds(prev => { const next = new Set(prev); next.delete(item.id); return next; });
                });
            }
        }
    }, [indexingQueue, activeJobIds, rateLimitPause, processQueueItem]);

    const handleMasterSync = async (setProgress: (msg: string | null) => void) => {
        if (!githubToken) return;
        try {
            setProgress("Fetching repositories...");
            await handleSyncRepositories();
            const freshProjects = await supabaseService.getProjects();
            setProjects(freshProjects); 
            for (const p of freshProjects) {
                if (p.fileCount === 0 || p.githubMetadata?.integrityStatus === 'corrupt') {
                    await supabaseService.enqueueJob(p.id, 'reindex', 100);
                }
            }
            addToast("Master Sync Completed. Background jobs running.", "success");
        } catch (error) { addToast(`Master Sync Failed`, "error"); }
    };

    return (
        <div className="h-screen w-screen flex flex-col bg-primary overflow-hidden font-sans text-text-primary relative isolate">
            <ParticlesBackground />
            <header className="h-14 bg-secondary/80 backdrop-blur-md border-b border-border-color flex items-center justify-between px-4 shrink-0 z-30">
                 <div className="flex items-center gap-4">
                     <button onClick={() => { setCurrentView('git'); setActiveGitSubTab('projects'); }} className="flex items-center gap-2 text-text-primary font-bold text-lg hover:text-accent transition-colors">
                        <GitIcon className="w-6 h-6 text-accent" /><span>Git<span className="text-accent">Project</span>Catalog</span>
                     </button>
                     <nav className="flex items-center gap-1">
                        <button onClick={() => setCurrentView('git')} className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${currentView === 'git' ? 'bg-tertiary text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>Projects</button>
                        <button onClick={() => setCurrentView('search')} className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${currentView === 'search' ? 'bg-tertiary text-text-primary' : 'text-text-secondary hover:text-text-primary'}`}>Search</button>
                     </nav>
                     <div className="h-6 w-px bg-border-color mx-2"></div>
                     <div className="flex items-center gap-1 bg-tertiary rounded-md p-1 border border-border-color">
                        {['github', 'npm', 'pypi', 'dockerhub'].map(src => (
                            <button
                                key={src}
                                onClick={() => setActiveSource(src)}
                                className={`px-3 py-1.5 text-xs font-medium rounded capitalize transition-colors ${activeSource === src ? 'bg-accent text-white' : 'text-text-secondary hover:text-text-primary'}`}
                            >
                                {src === 'dockerhub' ? 'DockerHub' : src === 'pypi' ? 'PyPI' : src === 'npm' ? 'NPM' : 'GitHub'}
                            </button>
                        ))}
                     </div>
                 </div>
                 <div className="flex-1 flex justify-center px-8">
                     {totalProjectsQueued > 0 && <div className="w-full max-w-sm"><ProgressBar current={completedProjectIds.size} total={totalProjectsQueued} label="Project Catalog Sync" /></div>}
                 </div>
                 <div className="flex items-center gap-3">
                    <JobBadge active={activeJobIds.size} queued={indexingQueue.length} />
                    <SupabaseStatus isSchemaSynced={isSchemaSynced} onClick={() => setIsSupabaseModalOpen(true)} />
                    <SettingsButton onClick={() => setIsSettingsOpen(true)} />
                 </div>
            </header>
            <main className="flex-1 overflow-hidden relative z-10">
                {!pageError && (currentView === 'git' ? (
                    <ProjectsView projects={projects} onDeleteRepo={async p => { await supabaseService.deleteProject(p.id); setProjects(prev => prev.filter(x => x.id !== p.id)); }} githubToken={githubToken} hasToken={!!githubToken} githubApiUrl={GITHUB_API_URL} loadingMessage={isLoading ? "Loading..." : null} pageError={null} lists={lists} repoListMembership={repoListMembership} onAddRepoToList={async (pid, lid) => { await supabaseService.addProjectToList(pid, lid); setRepoListMembership(p => ({ ...p, [pid]: [...(p[pid] || []), lid] })); }} onRemoveFromList={async (pid, lid) => { await supabaseService.removeProjectFromList(pid, lid); setRepoListMembership(p => ({ ...p, [pid]: (p[pid] || []).filter(id => id !== lid) })); }} activeListId={activeListId} setActiveListId={setActiveListId} allProjectsCount={projects.length} onShowManageListsModal={() => setIsManageListsModalOpen(true)} checkingForkStatus={checkingForkStatus} activeSubTab={activeGitSubTab} setActiveSubTab={setActiveGitSubTab} savedUsers={savedUsers} selectedUser={selectedGitUser} onSelectUser={setSelectedGitUser} onSaveUser={async u => { const nu = { ...u, id: uuidv4() }; await supabaseService.saveUser(nu); setSavedUsers(p => [...p, nu]); }} onDeleteUser={async id => { await supabaseService.deleteUser(id); setSavedUsers(p => p.filter(u => u.id !== id)); }} onSyncFollowing={async () => {}} isSyncingFollowing={false} onAddToCatalog={async () => {}} listCounts={listCounts} onIndexProject={p => supabaseService.enqueueJob(p.id, 'deep_analysis')} onRefreshProject={async p => supabaseService.enqueueJob(p.id, 'sync_fork')} onProjectUpdate={handleUpdateProject} activeSource={activeSource} />
                ) : (
                    <SearchView searchQuery={searchQuery} onSearchQueryChange={setSearchQuery} filters={filters} onFiltersChange={setFilters} githubToken={githubToken} githubApiUrl={GITHUB_API_URL} catalogedProjects={projects} onCatalogChange={async () => {}} onSearch={() => {}} activeSource={activeSource} />
                ))}
            </main>
            <AiChatBubble projects={projects} lists={lists} repoListMembership={repoListMembership} onCreateList={async (n, c) => { const nl = await supabaseService.createList({ name: n, color: c }); setLists(p => [...p, nl]); return nl; }} onAddRepoToList={async (pid, lid) => { await supabaseService.addProjectToList(pid, lid); }} onBatchAddRepoToList={async (pids, lid) => {}} githubToken={githubToken} githubApiUrl={GITHUB_API_URL} />
            <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} githubToken={githubToken} onSaveToken={setGithubToken} projects={projects} onRefetchRepositories={handleSyncRepositories} onUpdateSyncSetting={async () => {}} onRefreshAllForkStatuses={async () => {}} onSyncAllForks={async () => {}} autoSyncOnLoad={autoSyncOnLoad} onAutoSyncChange={setAutoSyncOnLoad} autoSyncForksHourly={autoSyncForksHourly} onAutoSyncForksHourlyChange={setAutoSyncForksHourly} onFullReIndex={async () => {}} onMasterSync={handleMasterSync} />
            <SupabaseModal isOpen={isSupabaseModalOpen} onClose={() => setIsSupabaseModalOpen(false)} />
        </div>
    );
};

export default App;
