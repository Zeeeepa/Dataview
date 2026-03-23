
import React, { useState, useCallback } from 'react';
import { SearchResults } from './SearchComponents';
import { searchGithub, getRepoDetails, GithubApiError, fetchTrendingRepos } from '../../services/githubService';
import { searchNpm, searchPypi, searchDockerHub, searchLibrariesIo } from '../../services/packageService';
import { SearchParams, SearchResult, GroupedCodeResult, SearchType, Project, SearchGithubRepo } from '../../types';
import { LoadingSpinner } from '../Shared';
import { ProjectFileTreeModal } from '../projects/ProjectModals'; // Consolidated Import
import { supabaseService } from '../../services/supabaseService';
import { SearchIcon } from '../icons';
import { SearchFilters } from './SearchComponents';
import { useToast } from '../../hooks/useToast';

interface SearchViewProps {
    searchQuery: string;
    onSearchQueryChange: (query: string) => void;
    filters: Omit<SearchParams, 'query' | 'githubToken'>;
    onFiltersChange: (filters: Omit<SearchParams, 'query' | 'githubToken'> | ((prevState: Omit<SearchParams, 'query' | 'githubToken'>) => Omit<SearchParams, 'query' | 'githubToken'>)) => void;
    githubToken: string;
    githubApiUrl: string;
    catalogedProjects: Project[];
    onCatalogChange: (repo: SearchGithubRepo) => Promise<void>;
    onSearch: (query: string, type: SearchType) => void;
    activeSource: string;
}

const SearchView: React.FC<SearchViewProps> = ({ searchQuery, onSearchQueryChange, filters, onFiltersChange, githubToken, githubApiUrl, catalogedProjects, onCatalogChange, onSearch, activeSource }) => {
    const [results, setResults] = useState<(SearchResult | GroupedCodeResult)[]>([]);
    const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [hasSearched, setHasSearched] = useState(false);
    const [repoForDetails, setRepoForDetails] = useState<Project | null>(null);
    const [isFetchingDetails, setIsFetchingDetails] = useState(false);
    
    const [lastSearch, setLastSearch] = useState<{ query: string, filters: typeof filters } | null>(null);
    const [nextPageToFetch, setNextPageToFetch] = useState<number | null>(null);
    const [continuationError, setContinuationError] = useState<string | null>(null);
    const { addToast } = useToast();

    const executeSearch = useCallback(async (currentQuery: string, currentFilters: typeof filters, startPage: number = 1) => {
        const sources = Array.isArray(currentFilters.source) ? currentFilters.source : (currentFilters.source ? [currentFilters.source] : ['github']);
        const isGithub = sources.includes('github');
        const packageSources = sources.filter(s => s !== 'github');
        
        if (isGithub && !githubToken) { addToast("GitHub token is required to perform a search.", 'error'); return; }
        // Allow empty query for GitHub (defaults to trending)
        if (!isGithub && packageSources.length > 0 && currentQuery.trim() === '') { addToast("Please enter a query to search.", 'error'); return; }

        const isImplicitTrending = isGithub && currentQuery.trim() === '';
        const effectiveSearchType = isImplicitTrending ? 'trending' : currentFilters.searchType;
        const effectiveLimit = isImplicitTrending ? 100 : currentFilters.limit;

        if (startPage === 1) {
            setLoadingMessage('Initializing search...'); setResults([]); setHasSearched(true); setLastSearch({ query: currentQuery, filters: currentFilters }); setNextPageToFetch(null); setError(null); 
        } else { setLoadingMessage('Continuing search...'); setNextPageToFetch(null); }
        setContinuationError(null);
        
        try {
            let allResults: (SearchResult | GroupedCodeResult)[] = [];

            // Fetch from Package Sources (only on first page)
            if (startPage === 1 && packageSources.length > 0) {
                const packagePromises = packageSources.map(async (src) => {
                    try {
                        if (src === 'npm') return await searchNpm(currentQuery);
                        if (src === 'pypi') return await searchPypi(currentQuery);
                        if (src === 'dockerhub') return await searchDockerHub(currentQuery);
                        if (src === 'libraries.io') return await searchLibrariesIo(currentQuery);
                    } catch (e) {
                        console.error(`Error searching ${src}:`, e);
                    }
                    return [];
                });
                
                const packageResults = await Promise.all(packagePromises);
                const flatPackageResults = packageResults.flat();
                allResults = [...flatPackageResults];
            }

            // Fetch from GitHub
            if (isGithub) {
                const fullParams: SearchParams = { ...currentFilters, query: currentQuery, githubToken, limit: effectiveLimit, searchType: effectiveSearchType };
                
                let searchResult;
                
                if (isImplicitTrending && startPage === 1) {
                     // Fetch 200 results (2 pages of 100) for implicit trending
                     const res1 = await fetchTrendingRepos(githubApiUrl, githubToken, currentFilters.trendingDateRange, currentFilters.language, 100, currentFilters.sort, currentQuery, 1);
                     
                     if (res1.error) {
                         searchResult = res1;
                     } else {
                         let items = res1.items;
                         let nextPage = res1.nextPage;
                         let stopped = res1.stoppedForRateLimit;
                         
                         if (nextPage && !stopped) {
                             const res2 = await fetchTrendingRepos(githubApiUrl, githubToken, currentFilters.trendingDateRange, currentFilters.language, 100, currentFilters.sort, currentQuery, 2);
                             if (!res2.error) {
                                 items = [...items, ...res2.items];
                                 nextPage = res2.nextPage; 
                                 stopped = res2.stoppedForRateLimit;
                             }
                         }
                         searchResult = { items, nextPage, stoppedForRateLimit: stopped, error: null };
                     }
                } else {
                    searchResult = effectiveSearchType === 'trending' 
                        ? await fetchTrendingRepos(githubApiUrl, githubToken, currentFilters.trendingDateRange, currentFilters.language, effectiveLimit, currentFilters.sort, currentQuery, startPage) 
                        : await searchGithub(githubApiUrl, fullParams, startPage);
                }

                const { items, nextPage, stoppedForRateLimit, error: apiError } = searchResult;

                if (apiError) throw new Error(apiError);
                if (stoppedForRateLimit && nextPage) { setNextPageToFetch(nextPage); setContinuationError('Search paused due to GitHub API rate limits.'); } 
                else if (nextPage) { setNextPageToFetch(nextPage); }
                else { setNextPageToFetch(null); }
                
                allResults = [...allResults, ...items];
            }

            setResults(prev => startPage > 1 ? [...prev, ...allResults] : allResults);
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'An unknown error occurred during search.';
            setError(errorMessage); addToast(`Search failed: ${errorMessage}`, 'error'); if(startPage === 1) setResults([]);
        } finally { setLoadingMessage(null); }
    }, [githubToken, githubApiUrl, onSearch, addToast]);
    
    const handleManualSearch = () => executeSearch(searchQuery, filters, 1);
    const handleContinueSearch = () => { if (lastSearch && nextPageToFetch) executeSearch(lastSearch.query, lastSearch.filters, nextPageToFetch); };
    
    const handleAddRepo = async (repoFullName: string) => {
        try {
            const [owner, repo] = repoFullName.split('/');
            const fullRepoDetails = await getRepoDetails(githubApiUrl, owner, repo, githubToken);
            await onCatalogChange(fullRepoDetails);
        } catch (error) { addToast('Failed to add repo.', 'error'); }
    };

    const handleCardClick = async (repoFullName: string) => {
        setIsFetchingDetails(true);
        try {
            const [owner, repo] = repoFullName.split('/');
            const fullRepoDetails = await getRepoDetails(githubApiUrl, owner, repo, githubToken);
            const project = await supabaseService.findProjectByGithubId(fullRepoDetails.id);
            if (project) setRepoForDetails(project);
            else addToast(`Could not find project details in the database.`, 'info');
        } catch (error) { addToast('Failed to fetch details.', 'error'); } finally { setIsFetchingDetails(false); }
    };

    const renderResults = () => {
        if (!hasSearched) return <div className="flex flex-col items-center justify-center h-full text-center p-8"><SearchIcon className="w-16 h-16 text-text-secondary/50 mb-4" /><h2 className="text-2xl font-bold text-text-primary">Search GitHub & Packages</h2><p className="text-text-secondary mt-2 max-w-md">Find repositories, code, users, and packages from NPM, PyPI, DockerHub, etc.</p></div>;
        if (loadingMessage && results.length === 0) return <div className="flex flex-col items-center justify-center h-full py-20"><LoadingSpinner /><p className="mt-4 text-lg text-text-secondary">{loadingMessage}</p></div>;
        if (error && results.length === 0) return <div className="bg-danger/10 border border-danger text-danger text-center p-4 rounded-md max-w-2xl mx-auto"><p className="font-semibold">Search Failed</p><p className="text-sm">{error}</p></div>;
        return <SearchResults results={results} searchType={filters.searchType} hasSearched={hasSearched} catalogedProjects={catalogedProjects} onAddToCatalog={handleAddRepo} onCardClick={handleCardClick} />;
    };

    return (
        <div className="flex flex-col h-full bg-primary">
            <header className="p-4 border-b border-border-color">
                <SearchFilters filters={filters} onFiltersChange={(newFilters) => onFiltersChange(prev => ({ ...prev, ...newFilters }))} searchQuery={searchQuery} onSearchQueryChange={onSearchQueryChange} onSearch={handleManualSearch} isLoading={!!loadingMessage} />
            </header>
            <main className="flex-1 p-6 overflow-y-auto">
                 {isFetchingDetails && <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50"><LoadingSpinner /></div>}
                 {repoForDetails && repoForDetails.type === 'github' && <ProjectFileTreeModal project={repoForDetails} githubToken={githubToken} githubApiUrl={githubApiUrl} onClose={() => setRepoForDetails(null)} onSelectUser={() => {}} />}
                {renderResults()}
                {nextPageToFetch && <div className="text-center mt-8 py-4">{continuationError && <div className="bg-yellow-400/10 border border-yellow-400/20 text-yellow-300 p-4 rounded-md max-w-2xl mx-auto mb-4"><p className="font-semibold">Search Paused</p><p className="text-sm">{continuationError}</p></div>}<button onClick={handleContinueSearch} disabled={!!loadingMessage} className="bg-accent text-white font-semibold px-6 py-3 rounded-md hover:bg-accent/80 transition-colors disabled:bg-gray-500 disabled:cursor-not-allowed">{loadingMessage ? 'Loading...' : 'Continue Search'}</button></div>}
            </main>
        </div>
    );
};

export default SearchView;
