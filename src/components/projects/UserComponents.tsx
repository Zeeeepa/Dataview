
import React, { useMemo, useState, useEffect } from 'react';
import { SavedUser, SearchGithubRepo } from '../../../types';
import { GithubIcon, TrashIcon, PlusIcon, XIcon, CheckIcon, UsersIcon, SearchIcon, SyncIcon, BookOpenIcon, SparklesIcon, ClockIcon } from '../icons';
import { RepoCard } from '../search/SearchComponents'; 
import { fetchUserRepos, fetchUserStarred, fetchUserStats } from '../../services/githubService';
import { supabaseService } from '../../services/supabaseService';
import { LoadingSpinner, SubTabs } from '../Shared';
import { timeAgo } from '../../utils/formatters';

// --- UserCard ---
interface UserCardProps {
    user: SavedUser;
    onDelete: (userId: string) => void;
    onSelect: (username: string) => void;
    // Props for lazy loading
    githubToken?: string;
    githubApiUrl?: string;
    onUpdateUser?: (user: SavedUser) => void;
}

export const UserCard: React.FC<UserCardProps> = ({ user, onDelete, onSelect, githubToken, githubApiUrl, onUpdateUser }) => {
    const [isLoadingStats, setIsLoadingStats] = useState(false);
    const [fetchFailed, setFetchFailed] = useState(false);

    useEffect(() => {
        // If we already failed once, don't try again to avoid loops
        if (fetchFailed) return;

        // Check for undefined explicitly. '0' is valid data.
        const needsRepos = user.metadata?.public_repos === undefined;
        const needsStars = user.metadata?.total_stars === undefined;
        
        if (!isLoadingStats && (needsRepos || needsStars) && githubToken && githubApiUrl && onUpdateUser) {
            setIsLoadingStats(true);
            fetchUserStats(githubApiUrl, user.username, githubToken)
                .then(stats => {
                    // Update user with stats. If stats are 0, they will no longer be undefined, stopping the loop.
                    const updatedUser: SavedUser = {
                        ...user,
                        metadata: {
                            ...user.metadata,
                            ...stats
                        }
                    };
                    onUpdateUser(updatedUser);
                })
                .catch(() => {
                    setFetchFailed(true);
                })
                .finally(() => setIsLoadingStats(false));
        }
    }, [user.username, user.metadata, githubToken, githubApiUrl, onUpdateUser, isLoadingStats, fetchFailed]); 
    
    const handleDelete = (e: React.MouseEvent) => {
        e.stopPropagation();
        onDelete(user.id);
    }
    
    const handleSelect = (e: React.MouseEvent) => {
        e.stopPropagation();
        onSelect(user.username);
    }

    return (
        <div 
            onClick={handleSelect}
            className="group relative bg-secondary border border-border-color rounded-lg p-4 text-center hover:border-accent transition-colors duration-200 flex flex-col h-full cursor-pointer shadow-sm"
        >
            <button onClick={handleDelete} className="absolute top-2 right-2 p-1.5 rounded-full text-text-secondary hover:bg-danger/20 hover:text-danger opacity-0 group-hover:opacity-100 transition-opacity z-10" aria-label={`Remove ${user.username}`}>
                <TrashIcon className="w-4 h-4" />
            </button>
            <div className="flex flex-col items-center">
                <img src={user.avatar_url || null} alt={user.username} className="w-16 h-16 rounded-full mb-3 border-2 border-border-color group-hover:border-accent transition-colors" />
                <h4 className="font-bold text-text-primary truncate w-full" title={user.username}>{user.username}</h4>
            </div>
            
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-border-color/50 pt-3 text-xs">
                <div className="flex flex-col items-center" title="Public Projects">
                    <span className="text-text-secondary mb-0.5 text-[10px] uppercase tracking-wider">Projects</span>
                    <span className="font-mono font-semibold text-accent text-sm">
                        {isLoadingStats ? <LoadingSpinner className="w-3 h-3 inline" /> : (user.metadata?.public_repos ?? '-')}
                    </span>
                </div>
                <div className="flex flex-col items-center" title="Starred Repositories">
                    <span className="text-text-secondary mb-0.5 text-[10px] uppercase tracking-wider">Starred</span>
                    <span className="font-mono font-semibold text-yellow-400 text-sm">
                        {isLoadingStats ? <LoadingSpinner className="w-3 h-3 inline" /> : (user.metadata?.total_stars ?? '-')}
                    </span>
                </div>
                 <div className="flex flex-col items-center" title="Latest Activity">
                    <span className="text-text-secondary mb-0.5 text-[10px] uppercase tracking-wider">Latest</span>
                    <span className="font-mono font-semibold text-text-primary text-sm">
                        {isLoadingStats ? <LoadingSpinner className="w-3 h-3 inline" /> : (user.metadata?.last_active ? timeAgo(user.metadata.last_active) : '-')}
                    </span>
                </div>
            </div>
        </div>
    );
};

// --- UserFilterHeader ---
interface UserFilterHeaderProps {
    username: string;
    avatarUrl: string;
    isSaved: boolean;
    onClear: () => void;
    onSave: () => void;
    lastSyncedAt?: string;
    onSync?: () => void;
    isSyncing?: boolean;
}

export const UserFilterHeader: React.FC<UserFilterHeaderProps> = ({ username, avatarUrl, isSaved, onClear, onSave, lastSyncedAt, onSync, isSyncing }) => {
    return (
        <div className="p-3 bg-secondary border border-border-color rounded-lg mb-3 flex items-center justify-between">
            <div className="flex items-center gap-3">
                <img src={avatarUrl || null} alt={username} className="w-8 h-8 rounded-full" />
                <div>
                    <h3 className="text-base font-semibold text-text-primary">{username}</h3>
                    {lastSyncedAt && isSaved && <p className="text-[10px] text-text-secondary">Synced {timeAgo(lastSyncedAt)}</p>}
                </div>
            </div>
            <div className="flex items-center gap-2">
                {isSaved ? (
                    <>
                        <button onClick={onSync} disabled={isSyncing} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-tertiary text-text-primary hover:bg-border-color rounded-md transition-colors disabled:opacity-50">
                            {isSyncing ? <LoadingSpinner className="w-3 h-3"/> : <SyncIcon className="w-3 h-3"/>}
                            {isSyncing ? 'Syncing...' : 'Sync Data'}
                        </button>
                        <button disabled className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-tertiary text-success rounded-md cursor-default opacity-80">
                            <CheckIcon className="w-4 h-4"/>
                            Saved
                        </button>
                    </>
                ) : (
                    <button onClick={onSave} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-tertiary text-text-secondary hover:bg-border-color hover:text-text-primary rounded-md transition-colors">
                        <PlusIcon className="w-4 h-4"/>
                        Save User
                    </button>
                )}
                <button onClick={onClear} className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-tertiary text-text-secondary hover:bg-border-color hover:text-text-primary rounded-md transition-colors">
                    <XIcon className="w-4 h-4"/>
                    Close
                </button>
            </div>
        </div>
    );
};

// --- UserProfileView ---
interface UserProfileViewProps {
    username: string;
    avatarUrl: string;
    githubToken: string;
    githubApiUrl: string;
    isSaved: boolean;
    onSave: () => void;
    onClear: () => void;
    onAddToCatalog: (repoFullName: string) => Promise<void>;
    catalogedRepoIds: Set<number>;
}

export const UserProfileView: React.FC<UserProfileViewProps> = ({ 
    username, avatarUrl, githubToken, githubApiUrl, isSaved, onSave, onClear, onAddToCatalog, catalogedRepoIds 
}) => {
    const [activeTab, setActiveTab] = useState('repos');
    const [repos, setRepos] = useState<SearchGithubRepo[]>([]);
    const [starred, setStarred] = useState<SearchGithubRepo[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [dbUser, setDbUser] = useState<SavedUser | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);

    // Initial Data Fetch Strategy:
    // 1. If user is saved, fetch from DB first (fast, offline capable).
    // 2. If data missing in DB or not saved, fetch from API.
    useEffect(() => {
        const loadInitialData = async () => {
            setIsLoading(true);
            setError(null);
            
            let loadedFromDb = false;

            if (isSaved) {
                try {
                    const savedData = await supabaseService.getSavedUser(username);
                    if (savedData) {
                        setDbUser(savedData);
                        if (savedData.cached_repos && savedData.cached_repos.length > 0) {
                            setRepos(savedData.cached_repos);
                            loadedFromDb = true;
                        }
                        if (savedData.cached_starred && savedData.cached_starred.length > 0) {
                            setStarred(savedData.cached_starred);
                        }
                    }
                } catch (e) {
                    console.warn("Failed to load cached user data", e);
                }
            }

            // If we didn't get repos from DB, and we have a token, fetch from API
            if (!loadedFromDb && githubToken) {
                await fetchFromApi();
            } else {
                setIsLoading(false);
            }
        };
        loadInitialData();
    }, [username, isSaved, githubToken]);

    // Handle Tab switching logic to load starred repos if not already loaded
    useEffect(() => {
        if (activeTab === 'starred' && starred.length === 0 && !isLoading) {
            if (dbUser?.cached_starred && dbUser.cached_starred.length > 0) {
                setStarred(dbUser.cached_starred);
            } else if (githubToken) {
                fetchFromApi(true); // Fetch starred specifically
            }
        }
    }, [activeTab, starred.length, dbUser, githubToken, isLoading]);

    const fetchFromApi = async (onlyStarred = false) => {
        if (!githubToken) {
            setError("GitHub token required to fetch fresh data.");
            setIsLoading(false);
            return;
        }
        
        setIsLoading(true);
        setError(null);
        try {
            if (!onlyStarred) {
                const repoData = await fetchUserRepos(githubApiUrl, username, githubToken);
                setRepos(repoData);
                // If saved, we will update the cache in the background or here? 
                // Let's defer cache update to explicit sync or save to avoid too many writes, 
                // OR auto-update if we are already saved.
                if (isSaved && dbUser) {
                    await supabaseService.saveUser({ ...dbUser, cached_repos: repoData });
                }
            }
            
            // Only fetch starred if we are on that tab or doing a full sync
            if (activeTab === 'starred' || onlyStarred) {
                const starredData = await fetchUserStarred(githubApiUrl, username, githubToken);
                setStarred(starredData);
                if (isSaved && dbUser) {
                    await supabaseService.saveUser({ ...dbUser, cached_starred: starredData });
                }
            }
        } catch (err: any) {
            setError(err.message);
        } finally {
            setIsLoading(false);
        }
    };

    const handleSync = async () => {
        if (!githubToken || !isSaved) return;
        setIsSyncing(true);
        try {
            const [repoData, starredData] = await Promise.all([
                fetchUserRepos(githubApiUrl, username, githubToken),
                fetchUserStarred(githubApiUrl, username, githubToken)
            ]);
            
            setRepos(repoData);
            setStarred(starredData);
            
            const updatedUser: SavedUser = {
                ...(dbUser || { id: `github-${username}`, type: 'github', username, avatar_url: avatarUrl, profile_url: '' }),
                id: dbUser?.id || `github-${username}`,
                cached_repos: repoData,
                cached_starred: starredData,
                last_synced_at: new Date().toISOString()
            };
            
            await supabaseService.saveUser(updatedUser);
            setDbUser(updatedUser);
        } catch (err: any) {
            setError(`Sync failed: ${err.message}`);
        } finally {
            setIsSyncing(false);
        }
    };

    const TABS = [
        { id: 'repos', label: `Repositories` },
        { id: 'starred', label: `Starred` }
    ];

    const displayItems = activeTab === 'repos' ? repos : starred;

    return (
        <div className="flex flex-col h-full bg-primary">
            <div className="shrink-0 px-4 pt-4">
                <UserFilterHeader 
                    username={username} 
                    avatarUrl={avatarUrl} 
                    isSaved={isSaved} 
                    onClear={onClear} 
                    onSave={() => { onSave(); handleSync(); }} // Sync immediately on save to populate cache
                    onSync={handleSync}
                    isSyncing={isSyncing}
                    lastSyncedAt={dbUser?.last_synced_at}
                />
                <SubTabs tabs={TABS} activeTab={activeTab} onTabClick={setActiveTab} />
            </div>
            
            <div className="flex-1 overflow-y-auto p-4">
                {isLoading && <div className="flex justify-center py-10"><LoadingSpinner /></div>}
                
                {error && <div className="text-danger text-center py-10 bg-danger/5 rounded m-4 p-4 border border-danger/20">{error}</div>}
                
                {!isLoading && !error && displayItems.length === 0 && (
                    <div className="text-center py-10 text-text-secondary">
                        No {activeTab === 'repos' ? 'repositories' : 'starred repositories'} found or cached.
                        {isSaved && !dbUser?.last_synced_at && <div className="mt-2 text-xs">Try clicking "Sync Data".</div>}
                    </div>
                )}

                {!isLoading && !error && displayItems.length > 0 && (
                     <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                        {displayItems.map(repo => (
                            <RepoCard 
                                key={repo.id}
                                repo={repo}
                                isAdded={catalogedRepoIds.has(repo.id)}
                                onAddToCatalog={onAddToCatalog}
                                onClick={(name) => window.open(repo.html_url, '_blank')}
                            />
                        ))}
                     </div>
                )}
            </div>
        </div>
    );
};


// --- SavedUsersView ---
interface SavedUsersViewProps {
    users: SavedUser[];
    onDeleteUser: (userId: string) => void;
    onSelectUser: (username: string) => void;
    onSyncFollowing: () => void;
    isSyncing: boolean;
    githubToken?: string;
    githubApiUrl?: string;
    onUpdateUser?: (user: SavedUser) => void;
    activeSource: string;
}

export const SavedUsersView: React.FC<SavedUsersViewProps> = ({ users, onDeleteUser, onSelectUser, onSyncFollowing, isSyncing, githubToken, githubApiUrl, onUpdateUser, activeSource }) => {
    const [searchTerm, setSearchTerm] = useState('');

    const filteredUsers = useMemo(() => {
        let result = users;
        if (activeSource) {
            result = result.filter(u => {
                const src = u.source || u.type || 'github';
                return src === activeSource;
            });
        }
        if (searchTerm) {
            result = result.filter(user => user.username.toLowerCase().includes(searchTerm.toLowerCase()));
        }
        return result.sort((a,b) => a.username.localeCompare(b.username));
    }, [users, searchTerm, activeSource]);

    // Only show empty state if NO users exist at all AND we are not searching
    if (users.length === 0 && !isSyncing && !searchTerm) {
        return (
             <div className="flex flex-col items-center justify-center h-full text-center p-8">
                <UsersIcon className="w-16 h-16 text-text-secondary mb-4" />
                <h2 className="text-2xl font-bold text-text-primary">No Saved Users</h2>
                <p className="text-text-secondary mt-2 max-w-md mb-6">
                    You haven't saved any GitHub users yet. Import users you follow on GitHub to get started.
                </p>
                <button onClick={onSyncFollowing} className="flex items-center gap-2 px-6 py-3 bg-accent text-white rounded-md hover:bg-accent/80 transition-colors">
                    <SyncIcon className="w-5 h-5"/> Sync Following
                </button>
            </div>
        )
    }
    
    return (
        <div className="p-4 overflow-y-auto flex flex-col h-full">
            <div className="flex flex-col sm:flex-row gap-4 mb-4 shrink-0">
                <div className="relative flex-1">
                    <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
                    <input
                        type="text"
                        placeholder={`Search saved users...`}
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-primary border border-border-color rounded-md pl-9 pr-4 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                </div>
                <button 
                    onClick={onSyncFollowing} 
                    disabled={isSyncing}
                    className="flex items-center gap-2 px-4 py-2 bg-tertiary border border-border-color text-text-primary rounded-md hover:bg-border-color transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                    {isSyncing ? <LoadingSpinner className="w-4 h-4"/> : <SyncIcon className="w-4 h-4"/>}
                    {isSyncing ? 'Syncing...' : 'Sync Following'}
                </button>
            </div>

            {filteredUsers.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8 gap-4">
                    {filteredUsers.map(user => (
                        <UserCard 
                            key={user.id}
                            user={user}
                            onDelete={onDeleteUser}
                            onSelect={onSelectUser}
                            githubToken={githubToken}
                            githubApiUrl={githubApiUrl}
                            onUpdateUser={onUpdateUser}
                        />
                    ))}
                    {isSyncing && (
                        <div className="flex flex-col items-center justify-center p-4 bg-tertiary rounded-lg border border-border-color opacity-75">
                            <LoadingSpinner className="w-8 h-8 mb-2" />
                            <span className="text-sm text-text-secondary">Syncing...</span>
                        </div>
                    )}
                </div>
            ) : isSyncing ? (
                 <div className="flex flex-col items-center justify-center h-64 text-center">
                    <LoadingSpinner className="w-8 h-8 mb-4" />
                    <h3 className="text-lg font-medium text-text-primary">Syncing Users...</h3>
                    <p className="text-text-secondary mt-1">Please wait while we fetch your data.</p>
                </div>
            ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
                    <SearchIcon className="w-16 h-16 text-text-secondary mb-4" />
                    <h2 className="text-xl font-bold text-text-primary">No Matching Users</h2>
                    <p className="text-text-secondary mt-2 max-w-md">
                        No saved users match your search criteria.
                    </p>
                </div>
            )}
        </div>
    );
};
