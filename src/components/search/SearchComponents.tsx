
import React, { useState, useRef, useEffect } from 'react';
import { SearchIcon, ClockIcon, GithubIcon, CheckIcon, PlusIcon } from '../icons';
import { SearchHistoryItem, SearchParams, SearchType, SearchGithubRepo, SearchGithubUser, GroupedCodeResult, Project, SearchResult, SearchGithubCodeItem, PackageResult } from '../../types';
import { LoadingSpinner } from '../Shared';

// --- GlobalSearchBar ---
// ... (keep GlobalSearchBar as is)

// --- SearchFilters ---
interface SearchFiltersProps {
    filters: Omit<SearchParams, 'query' | 'githubToken'>;
    onFiltersChange: (filters: Partial<Omit<SearchParams, 'query' | 'githubToken'>>) => void;
    searchQuery: string;
    onSearchQueryChange: (q: string) => void;
    onSearch: () => void;
    isLoading: boolean;
}

export const SearchFilters: React.FC<SearchFiltersProps> = ({ filters, onFiltersChange, searchQuery, onSearchQueryChange, onSearch, isLoading }) => {
    return (
        <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4">
                <div className="flex-1 relative">
                    <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => onSearchQueryChange(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && onSearch()}
                        placeholder="Search for repositories... (leave empty for trending)"
                        className="w-full bg-tertiary border border-border-color rounded-md pl-10 pr-4 py-2 text-sm focus:outline-none focus:border-accent"
                    />
                </div>
                <button 
                    onClick={onSearch} 
                    disabled={isLoading}
                    className="px-6 py-2 bg-accent text-white rounded-md font-medium hover:bg-accent/80 disabled:opacity-50"
                >
                    Search
                </button>
            </div>
            
            <div className="flex flex-wrap gap-4 items-center">
                {(Array.isArray(filters.source) ? filters.source.includes('github') : filters.source === 'github') && (
                    <div className="flex flex-col gap-1">
                        <span className="text-[10px] uppercase text-text-secondary font-semibold tracking-wider">Type</span>
                        <div className="bg-tertiary rounded-md p-1 flex border border-border-color">
                            {(['trending', 'repositories', 'code', 'users'] as SearchType[]).map(type => (
                                <button
                                    key={type}
                                    onClick={() => onFiltersChange({ searchType: type })}
                                    className={`px-3 py-1.5 text-xs font-medium rounded capitalize ${filters.searchType === type ? 'bg-accent text-white' : 'text-text-secondary hover:text-text-primary'}`}
                                >
                                    {type}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {(Array.isArray(filters.source) ? filters.source.includes('github') : filters.source === 'github') && filters.searchType === 'trending' && (
                   <div className="flex flex-col gap-1">
                        <span className="text-[10px] uppercase text-text-secondary font-semibold tracking-wider">Time Range</span>
                        <select 
                            value={filters.trendingDateRange} 
                            onChange={(e) => onFiltersChange({ trendingDateRange: e.target.value as any })}
                            className="bg-tertiary border border-border-color rounded-md px-3 py-1.5 text-xs text-text-secondary focus:outline-none h-[34px]"
                        >
                            <option value="day">Today</option>
                            <option value="week">This Week</option>
                            <option value="month">This Month</option>
                        </select>
                   </div>
                )}

                {(Array.isArray(filters.source) ? filters.source.includes('github') : filters.source === 'github') && (filters.searchType === 'repositories' || filters.searchType === 'trending') && (
                    <div className="flex flex-col gap-1">
                        <span className="text-[10px] uppercase text-text-secondary font-semibold tracking-wider">Filters</span>
                        <div className="flex gap-2">
                            <div className="flex items-center gap-1 bg-tertiary border border-border-color rounded-md px-2 py-0.5 h-[34px]" title="Results Limit">
                                <span className="text-xs text-text-secondary">Limit:</span>
                                <input
                                    type="number"
                                    value={filters.limit}
                                    onChange={(e) => onFiltersChange({ limit: parseInt(e.target.value) || 30 })}
                                    className="w-12 bg-transparent text-xs text-text-primary focus:outline-none text-right"
                                    min={1}
                                    max={100}
                                />
                            </div>

                            <select 
                                value={filters.language} 
                                onChange={(e) => onFiltersChange({ language: e.target.value })}
                                className="bg-tertiary border border-border-color rounded-md px-3 py-1.5 text-xs text-text-secondary focus:outline-none h-[34px]"
                            >
                                <option value="">All Languages</option>
                                <option value="javascript">JavaScript</option>
                                <option value="typescript">TypeScript</option>
                                <option value="python">Python</option>
                                <option value="java">Java</option>
                                <option value="go">Go</option>
                                <option value="rust">Rust</option>
                            </select>
                            <select 
                                value={filters.sort} 
                                onChange={(e) => onFiltersChange({ sort: e.target.value as any })}
                                className="bg-tertiary border border-border-color rounded-md px-3 py-1.5 text-xs text-text-secondary focus:outline-none h-[34px]"
                            >
                                <option value="stars">Most Stars</option>
                                <option value="forks">Most Forks</option>
                                <option value="updated">Recently Updated</option>
                            </select>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

// --- Result Cards ---
export const RepoCard: React.FC<{
    repo: SearchGithubRepo;
    isAdded: boolean;
    onAddToCatalog: (repoFullName: string) => void;
    onClick: (repoFullName: string) => void;
}> = ({ repo, isAdded, onAddToCatalog, onClick }) => (
    <div onClick={() => onClick(repo.full_name)} className="bg-secondary border border-border-color rounded-lg p-4 flex flex-col h-full hover:border-accent cursor-pointer group transition-colors">
        <div className="flex items-start justify-between mb-2">
            <div className="flex items-center gap-2">
                <img src={repo.owner.avatar_url || null} alt={repo.owner.login} className="w-6 h-6 rounded-full" />
                <a href={repo.html_url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-accent hover:underline" onClick={e => e.stopPropagation()}>{repo.name}</a>
            </div>
            {isAdded ? (
                <span className="text-success" title="Already in catalog"><CheckIcon className="w-5 h-5"/></span>
            ) : (
                <button onClick={(e) => { e.stopPropagation(); onAddToCatalog(repo.full_name); }} className="text-text-secondary hover:text-accent"><PlusIcon className="w-5 h-5"/></button>
            )}
        </div>
        <p className="text-xs text-text-secondary mb-4 line-clamp-2 flex-1">{repo.description}</p>
        <div className="flex items-center gap-4 text-xs text-text-secondary mt-auto">
            <span>⭐ {repo.stargazers_count}</span>
            <span>🍴 {repo.forks_count}</span>
            {repo.language && <span>{repo.language}</span>}
        </div>
    </div>
);

export const PackageCard: React.FC<{ pkg: PackageResult }> = ({ pkg }) => (
    <a href={pkg.url} target="_blank" rel="noreferrer" className="bg-secondary border border-border-color rounded-lg p-4 flex flex-col h-full hover:border-accent cursor-pointer group transition-colors">
        <div className="flex items-start justify-between mb-2">
            <div className="flex items-center gap-2">
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                    pkg.source === 'npm' ? 'bg-red-500/10 text-red-500' :
                    pkg.source === 'pypi' ? 'bg-blue-500/10 text-blue-500' :
                    pkg.source === 'dockerhub' ? 'bg-cyan-500/10 text-cyan-500' :
                    'bg-purple-500/10 text-purple-500'
                }`}>{pkg.source}</span>
                <span className="text-sm font-semibold text-accent hover:underline truncate">{pkg.name}</span>
            </div>
        </div>
        <p className="text-xs text-text-secondary mb-4 line-clamp-3 flex-1">{pkg.description}</p>
        <div className="flex items-center gap-4 text-xs text-text-secondary mt-auto">
            {pkg.updatedAt && <span>Updated: {new Date(pkg.updatedAt).toLocaleDateString()}</span>}
            {pkg.stars !== undefined && <span>⭐ {pkg.stars}</span>}
            {pkg.downloads !== undefined && <span>⬇️ {pkg.downloads}</span>}
        </div>
    </a>
);

export const SearchUserCard: React.FC<{ user: SearchGithubUser }> = ({ user }) => (
    <a href={user.html_url} target="_blank" rel="noreferrer" className="bg-secondary border border-border-color rounded-lg p-4 flex flex-col items-center text-center hover:border-accent transition-colors">
        <img src={user.avatar_url || null} alt={user.login} className="w-16 h-16 rounded-full mb-3" />
        <h3 className="font-semibold text-text-primary">{user.login}</h3>
    </a>
);

export const CodeResultGroupCard: React.FC<{ group: GroupedCodeResult }> = ({ group }) => (
    <div className="bg-secondary border border-border-color rounded-lg p-4">
        <div className="flex items-center gap-2 mb-3 pb-2 border-b border-border-color/50">
            <GithubIcon className="w-5 h-5" />
            <span className="font-semibold text-text-primary">{group.repository.full_name}</span>
        </div>
        <div className="space-y-2">
            {group.files.map((file, i) => (
                <div key={i} className="bg-tertiary rounded-md p-2 text-sm">
                    <a href={file.html_url} target="_blank" rel="noreferrer" className="text-accent hover:underline font-mono block mb-1">{file.path}</a>
                    {file.text_matches?.map((match, j) => (
                         <div key={j} className="text-xs text-text-secondary font-mono bg-primary p-1 rounded truncate">
                            ...{match.fragment}...
                         </div>
                    ))}
                </div>
            ))}
        </div>
    </div>
);

// --- SearchResults ---
interface SearchResultsProps {
    results: (SearchResult | GroupedCodeResult)[];
    searchType: SearchType;
    hasSearched: boolean;
    catalogedProjects: Project[];
    onAddToCatalog: (repoFullName: string) => void;
    onCardClick: (repoFullName: string) => void;
}

const NoResults: React.FC<{title: string, message: string}> = ({ title, message }) => (
    <div className="text-center py-20">
        <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-secondary">
            <SearchIcon className="h-8 w-8 text-text-secondary" />
        </div>
        <h3 className="mt-4 text-xl font-medium text-text-primary">{title}</h3>
        <p className="mt-1 text-md text-text-secondary">{message}</p>
    </div>
);

export const SearchResults: React.FC<SearchResultsProps> = ({ results, searchType, hasSearched, catalogedProjects, onAddToCatalog, onCardClick }) => {
    if (hasSearched && results.length === 0) {
        return <NoResults title="No Results Found" message="Try adjusting your search filters or query for better results." />;
    }

    // Check if results are packages
    const firstResult = results[0];
    const isPackage = firstResult && 'source' in firstResult && firstResult.source !== 'github';

    if (isPackage) {
        return (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
                {(results as PackageResult[]).map((pkg) => (
                    <PackageCard key={`${pkg.source}-${pkg.id}`} pkg={pkg} />
                ))}
            </div>
        );
    }

    if (searchType === 'repositories' || searchType === 'trending') {
        return (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-4">
                {(results as SearchGithubRepo[]).map((repo) => (
                    <RepoCard 
                        key={repo.id} 
                        repo={repo}
                        isAdded={catalogedProjects.some(p => p.type === 'github' && p.githubMetadata?.repoId === repo.id)}
                        onAddToCatalog={onAddToCatalog}
                        onClick={onCardClick}
                    />
                ))}
            </div>
        );
    }

    if (searchType === 'code') {
        const groupedResults = results as GroupedCodeResult[];
        return (
            <div className="space-y-4 max-w-5xl mx-auto">
                 {groupedResults.map(group => (
                    <CodeResultGroupCard key={group.repository.full_name} group={group} />
                 ))}
            </div>
        );
    }
    
    if (searchType === 'users') {
        return (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {(results as SearchGithubUser[]).map((user) => <SearchUserCard key={user.id} user={user} />)}
            </div>
        );
    }
    
    return null;
};
