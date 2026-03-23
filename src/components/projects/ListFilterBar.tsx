
import React, { useState } from 'react';
import { ProjectList, ProjectSortOption } from '../../../types';
import { SearchIcon, PlusIcon, GithubIcon } from '../icons';

interface ListFilterBarProps {
    lists: ProjectList[];
    activeListId: string;
    onSelectList: (id: string) => void;
    repoListMembership: Record<string, string[]>;
    allProjectsCount: number;
    onShowManageListsModal: () => void;
    filterText: string;
    onFilterTextChange: (text: string) => void;
    isCodeSearching: boolean;
    layout: 'grid' | 'list';
    onLayoutChange: (layout: 'grid' | 'list') => void;
    languageFilter: string;
    onLanguageFilterChange: (lang: string) => void;
    forkStatusFilter: string;
    onForkStatusFilterChange: (status: string) => void;
    availableLanguages: string[];
    sortOption?: ProjectSortOption;
    onSortOptionChange?: (sort: ProjectSortOption) => void;
    listCounts?: Record<string, number>;
    unassignedCount?: number;
}

const ListFilterBar: React.FC<ListFilterBarProps> = ({
    lists, activeListId, onSelectList, allProjectsCount, onShowManageListsModal,
    filterText, onFilterTextChange, isCodeSearching, layout, onLayoutChange,
    languageFilter, onLanguageFilterChange, forkStatusFilter, onForkStatusFilterChange, availableLanguages,
    repoListMembership, sortOption = 'latest_to_oldest', onSortOptionChange, listCounts = {}, unassignedCount
}) => {
    
    const displayUnassignedCount = unassignedCount !== undefined ? unassignedCount : 0;

    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 pb-2">
                <button
                    onClick={() => onSelectList('all')}
                    className={`px-3 py-1.5 text-sm rounded-full whitespace-nowrap transition-colors ${activeListId === 'all' ? 'bg-accent text-white' : 'bg-tertiary text-text-secondary hover:text-text-primary'}`}
                >
                    All Projects ({allProjectsCount})
                </button>
                
                 <button
                    onClick={() => onSelectList('unassigned')}
                    className={`px-3 py-1.5 text-sm rounded-full whitespace-nowrap transition-colors border border-dashed border-border-color ${activeListId === 'unassigned' ? 'bg-white/10 text-white' : 'bg-tertiary text-text-secondary hover:text-text-primary'}`}
                >
                    Unassigned ({displayUnassignedCount})
                </button>

                {lists.filter(l => !l.isHidden).map(list => (
                    <button
                        key={list.id}
                        onClick={() => onSelectList(list.id)}
                        className={`px-3 py-1.5 text-sm rounded-full whitespace-nowrap transition-colors flex items-center gap-2 ${activeListId === list.id ? 'bg-white/10 text-white border border-transparent' : 'bg-tertiary text-text-secondary hover:text-text-primary'}`}
                        style={activeListId === list.id ? { borderColor: list.color } : {}}
                    >
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: list.color }}></span>
                        {list.name} <span className="opacity-60 text-xs">({listCounts[list.id] || 0})</span>
                    </button>
                ))}
                <button onClick={onShowManageListsModal} className="px-3 py-1.5 text-sm rounded-full bg-tertiary text-text-secondary hover:text-text-primary border border-dashed border-border-color flex items-center gap-1">
                    <PlusIcon className="w-3 h-3" /> Lists
                </button>
            </div>
            
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="relative w-full sm:max-w-md">
                    <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-secondary" />
                    <input
                        type="text"
                        value={filterText}
                        onChange={(e) => onFilterTextChange(e.target.value)}
                        placeholder={isCodeSearching ? "Searching code..." : "Filter projects or search code..."}
                        className="w-full bg-tertiary border border-border-color rounded-md pl-10 pr-4 py-1.5 text-sm focus:outline-none focus:border-accent"
                    />
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
                    {onSortOptionChange && (
                        <select value={sortOption} onChange={(e) => onSortOptionChange(e.target.value as ProjectSortOption)} className="bg-tertiary border border-border-color rounded-md px-2 py-1.5 text-sm text-text-secondary focus:outline-none">
                            <option value="latest_to_oldest">Publish Latest to Oldest</option>
                            <option value="oldest_to_latest">Publish Oldest to Latest</option>
                            <option value="size_asc">Size Smallest to Biggest</option>
                            <option value="size_desc">Size Biggest to Smallest</option>
                            <option value="files_asc">Files Low to Most</option>
                            <option value="files_desc">Files Most to Low</option>
                            <option value="name_asc">Name (A-Z)</option>
                        </select>
                    )}

                     <select value={languageFilter} onChange={(e) => onLanguageFilterChange(e.target.value)} className="bg-tertiary border border-border-color rounded-md px-2 py-1.5 text-sm text-text-secondary focus:outline-none">
                        <option value="all">All Languages</option>
                        {availableLanguages.map(lang => <option key={lang} value={lang}>{lang}</option>)}
                    </select>
                    <select value={forkStatusFilter} onChange={(e) => onForkStatusFilterChange(e.target.value)} className="bg-tertiary border border-border-color rounded-md px-2 py-1.5 text-sm text-text-secondary focus:outline-none">
                        <option value="all">All Statuses</option>
                        <option value="needs_sync">Needs Sync</option>
                        <option value="up_to_date">Up to Date</option>
                        <option value="is_fork">Forked</option>
                        <option value="not_fork">Source</option>
                    </select>
                    <div className="flex bg-tertiary rounded-md p-0.5 border border-border-color">
                        <button onClick={() => onLayoutChange('grid')} className={`p-1 rounded ${layout === 'grid' ? 'bg-accent text-white' : 'text-text-secondary'}`}>
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>
                        </button>
                        <button onClick={() => onLayoutChange('list')} className={`p-1 rounded ${layout === 'list' ? 'bg-accent text-white' : 'text-text-secondary'}`}>
                            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ListFilterBar;
