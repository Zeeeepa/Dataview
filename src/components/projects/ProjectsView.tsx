
import React, { useState, useMemo, useEffect } from 'react';
import { Project, ProjectList, SavedUser, SearchGithubRepo, ProjectSortOption } from '../../../types';
import { ConfirmationModal } from '../Shared';
import { LoadingSpinner } from '../Shared';
import { ProjectFileTreeModal, ForkDiffModal, ModuleListModal } from './ProjectModals'; 
import ProjectGrid from './ProjectGrid';
import { GithubIcon } from '../icons';
import ListFilterBar from './ListFilterBar';
import { useDebounce } from '../../hooks/useDebounce';
import { searchCodeInRepos } from '../../services/githubService';
import { useLocalStorage } from '../../hooks/useLocalStorage';
import { ProjectListItem } from './ProjectItems';
import { SubTabs } from '../Shared';
import { SavedUsersView, UserProfileView } from './UserComponents';
import { useToast } from '../../hooks/useToast';
import Fuse from 'fuse.js';

interface ProjectsViewProps {
    projects: Project[];
    onDeleteRepo: (project: Project) => Promise<void>;
    githubToken: string;
    hasToken: boolean;
    githubApiUrl: string;
    loadingMessage: string | null;
    pageError: string | null;
    lists: ProjectList[];
    repoListMembership: Record<string, string[]>;
    onAddRepoToList: (projectId: string, listId: string) => Promise<void>;
    onRemoveFromList: (projectId: string, listId: string) => Promise<void>;
    activeListId: string;
    setActiveListId: (listId: string) => void;
    allProjectsCount: number;
    onShowManageListsModal: () => void;
    checkingForkStatus: Set<string>;
    activeSubTab: string;
    setActiveSubTab: (tabId: string) => void;
    savedUsers: SavedUser[];
    selectedUser: string | null;
    onSelectUser: (username: string | null) => void;
    onSaveUser: (user: Omit<SavedUser, 'id'>) => Promise<void>;
    onDeleteUser: (userId: string) => Promise<void>;
    onSyncFollowing: () => void;
    isSyncingFollowing: boolean;
    onAddToCatalog: (repo: SearchGithubRepo) => Promise<void>;
    listCounts: Record<string, number>;
    onIndexProject: (project: Project) => void;
    onRefreshProject: (project: Project) => Promise<void>;
    onProjectUpdate?: (projectId: string, updates: Partial<Project>) => void;
    activeSource: string;
}

export default function ProjectsView({ 
    projects, onDeleteRepo, githubToken, hasToken, githubApiUrl, loadingMessage, pageError, lists, repoListMembership, onAddRepoToList, onRemoveFromList, activeListId, setActiveListId, allProjectsCount, onShowManageListsModal, checkingForkStatus, activeSubTab, setActiveSubTab, savedUsers, selectedUser, onSelectUser, onSaveUser, onDeleteUser, onSyncFollowing, isSyncingFollowing, onAddToCatalog, listCounts, onIndexProject, onRefreshProject, onProjectUpdate, activeSource
}: ProjectsViewProps) {
  const [repoToDelete, setRepoToDelete] = useState<Project | null>(null);
  const [activeProjectIdForFileTree, setActiveProjectIdForFileTree] = useState<string | null>(null);
  const [activeProjectIdForDiff, setActiveProjectIdForDiff] = useState<string | null>(null);
  const [activeProjectIdForModules, setActiveProjectIdForModules] = useState<string | null>(null);
  
  const [layout, setLayout] = useLocalStorage<'grid' | 'list'>('projects-layout', 'grid');
  const [filterText, setFilterText] = useState('');
  const [languageFilter, setLanguageFilter] = useState('all');
  const [forkStatusFilter, setForkStatusFilter] = useState('all');
  
  // Default arrangement: Files Most to Fewest
  const [sortOption, setSortOption] = useState<ProjectSortOption>('files_desc');

  const debouncedFilterText = useDebounce(filterText, 300);
  const [isCodeSearching, setIsCodeSearching] = useState(false);
  const [codeSearchRepoIds, setCodeSearchRepoIds] = useState<Set<number> | null>(null);
  const { addToast } = useToast();

  const repoForFileTree = useMemo(() => projects.find(p => p.id === activeProjectIdForFileTree) || null, [projects, activeProjectIdForFileTree]);
  const repoForDiff = useMemo(() => projects.find(p => p.id === activeProjectIdForDiff) || null, [projects, activeProjectIdForDiff]);
  const repoForModules = useMemo(() => projects.find(p => p.id === activeProjectIdForModules) || null, [projects, activeProjectIdForModules]);

  const unassignedProjectsCount = useMemo(() => {
    return projects.filter(p => !repoListMembership[p.id] || repoListMembership[p.id].length === 0).length;
  }, [projects, repoListMembership]);

  // Configure Fuse.js for fuzzy filtering
  const fuse = useMemo(() => {
      return new Fuse(projects, {
          keys: [
              'name', 
              'description', 
              'githubMetadata.fullName', 
              'githubMetadata.topics',
              'aiTags'
          ],
          threshold: 0.3,
          ignoreLocation: true
      });
  }, [projects]);

  useEffect(() => {
    const performSearch = async () => {
        if (!debouncedFilterText) { setCodeSearchRepoIds(null); return; }
        const isCodeQuery = /[:=(){}[\]]/.test(debouncedFilterText) || debouncedFilterText.split(' ').length > 2;
        if (isCodeQuery) {
            setIsCodeSearching(true);
            setCodeSearchRepoIds(null);
            try {
                const reposToSearch = projects.filter(p => p.githubMetadata).map(p => ({ fullName: p.githubMetadata!.fullName, id: p.githubMetadata!.repoId }));
                const { repoIds } = await searchCodeInRepos(githubApiUrl, githubToken, debouncedFilterText, reposToSearch);
                setCodeSearchRepoIds(repoIds);
            } catch (error) { setCodeSearchRepoIds(new Set()); } finally { setIsCodeSearching(false); }
        } else { setCodeSearchRepoIds(null); }
    };
    performSearch();
  }, [debouncedFilterText, projects, githubToken, githubApiUrl]);

  const availableLanguages = useMemo(() => {
    const langs = new Set<string>();
    projects.forEach(p => { if (p.githubMetadata?.language) langs.add(p.githubMetadata.language); });
    return Array.from(langs).sort();
  }, [projects]);

  const filteredProjects = useMemo(() => {
    let visibleProjects = projects;

    if (activeListId !== 'all') {
        if (activeListId === 'unassigned') {
             visibleProjects = visibleProjects.filter(p => !repoListMembership[p.id] || repoListMembership[p.id].length === 0);
        } else {
             visibleProjects = visibleProjects.filter(p => repoListMembership[p.id]?.includes(activeListId));
        }
    }

    if (codeSearchRepoIds !== null) {
        visibleProjects = visibleProjects.filter(p => p.githubMetadata && codeSearchRepoIds.has(p.githubMetadata.repoId));
    } else if (debouncedFilterText) {
        const fuseResults = fuse.search(debouncedFilterText);
        const resultIds = new Set(fuseResults.map(r => r.item.id));
        visibleProjects = visibleProjects.filter(p => resultIds.has(p.id));
    }

    if (languageFilter !== 'all') visibleProjects = visibleProjects.filter(p => p.githubMetadata?.language === languageFilter);

    if (activeSource) {
        visibleProjects = visibleProjects.filter(p => {
            const src = p.source || 'github';
            return src === activeSource;
        });
    }

    if (forkStatusFilter !== 'all') {
        visibleProjects = visibleProjects.filter(p => {
            const isFork = p.githubMetadata?.isFork ?? false;
            const needsSync = (p.githubMetadata?.syncInfo?.behindBy ?? 0) > 0;
            switch(forkStatusFilter) { 
                case 'needs_sync': return isFork && needsSync; 
                case 'up_to_date': return isFork && !needsSync; 
                case 'is_fork': return isFork; 
                case 'not_fork': return !isFork; 
                default: return true; 
            }
        });
    }

    return [...visibleProjects].sort((a, b) => {
        const dateA = a.githubMetadata?.pushedAt ? new Date(a.githubMetadata.pushedAt).getTime() : 0;
        const dateB = b.githubMetadata?.pushedAt ? new Date(b.githubMetadata.pushedAt).getTime() : 0;
        const sizeA = a.githubMetadata?.size || 0;
        const sizeB = b.githubMetadata?.size || 0;
        const filesA = a.fileCount || 0;
        const filesB = b.fileCount || 0;

        switch (sortOption) {
            case 'latest_to_oldest': return dateB - dateA;
            case 'oldest_to_latest': return dateA - dateB;
            case 'size_asc': return sizeA - sizeB;
            case 'size_desc': return sizeB - sizeA;
            case 'files_asc': return filesA - filesB;
            case 'files_desc': return filesB - filesA;
            case 'name_asc': return a.name.localeCompare(b.name);
            default: return 0;
        }
    });
  }, [projects, debouncedFilterText, codeSearchRepoIds, languageFilter, forkStatusFilter, activeListId, repoListMembership, sortOption, fuse]);

  const confirmDeleteRepo = async () => { if (repoToDelete) { await onDeleteRepo(repoToDelete); setRepoToDelete(null); } };
  
  const TABS = [{ id: 'projects', label: 'Projects' }, { id: 'users', label: 'Saved Users' }];

  const selectedUserDetails = useMemo(() => {
    if (!selectedUser) return null;
    const projectByUser = projects.find(p => p.githubMetadata?.owner.login === selectedUser);
    if (projectByUser) return { username: selectedUser, avatar_url: projectByUser.githubMetadata!.owner.avatar_url };
    const savedUser = savedUsers.find(u => u.username === selectedUser);
    return savedUser ? { username: savedUser.username, avatar_url: savedUser.avatar_url } : null;
  }, [selectedUser, projects, savedUsers]);
  
  const handleViewProject = (p: Project) => {
    if (p.type !== 'github' || !p.githubMetadata) {
        addToast("Cannot view files: Missing GitHub metadata.", "error");
        return;
    }
    setActiveProjectIdForFileTree(p.id);
  };

  if (selectedUserDetails) {
      return (
          <UserProfileView 
             username={selectedUserDetails.username}
             avatarUrl={selectedUserDetails.avatar_url}
             githubToken={githubToken}
             githubApiUrl={githubApiUrl}
             isSaved={savedUsers.some(u => u.username === selectedUserDetails.username)}
             onSave={() => onSaveUser({ type: 'github', username: selectedUserDetails.username, avatar_url: selectedUserDetails.avatar_url, profile_url: `https://github.com/${selectedUserDetails.username}` })}
             onClear={() => onSelectUser(null)}
             onAddToCatalog={async (fullName) => {
                 onAddToCatalog({ full_name: fullName, owner: { login: fullName.split('/')[0] } } as any);
             }}
             catalogedRepoIds={new Set(projects.filter(p => p.type === 'github').map(p => p.githubMetadata!.repoId))}
          />
      );
  }

  const renderContent = () => {
    if (!hasToken) return <div className="flex flex-col items-center justify-center h-full text-center p-8"><GithubIcon className="w-16 h-16 text-text-secondary mb-4" /><h2 className="text-2xl font-bold text-text-primary">Connect Your GitHub Account</h2><p className="text-text-secondary mt-2 max-w-md">Please add a GitHub Personal Access Token in settings.</p></div>;
    if (loadingMessage) return <div className="flex flex-col items-center justify-center h-full"><LoadingSpinner /><p className="mt-4">{loadingMessage}</p></div>;
    if (pageError) return <div className="bg-danger/20 border border-danger text-danger p-4 rounded-md m-4">{pageError}</div>;

    const activeList = lists.find(l => l.id === activeListId);

    return (
      <div className="h-full w-full bg-primary text-text-primary overflow-hidden flex flex-col">
          <header className="px-4 pt-3 shrink-0 border-b border-border-color">
              <SubTabs tabs={TABS} activeTab={activeSubTab} onTabClick={setActiveSubTab} className="-mb-px" />
          </header>
          
          {activeSubTab === 'projects' && (
              <main className="flex-1 overflow-y-auto p-3">
                  <div className="mb-3">
                      <ListFilterBar 
                        lists={lists} activeListId={activeListId} onSelectList={setActiveListId} repoListMembership={repoListMembership} allProjectsCount={allProjectsCount} onShowManageListsModal={onShowManageListsModal} filterText={filterText} onFilterTextChange={setFilterText} isCodeSearching={isCodeSearching} layout={layout} onLayoutChange={setLayout} languageFilter={languageFilter} onLanguageFilterChange={setLanguageFilter} forkStatusFilter={forkStatusFilter} onForkStatusFilterChange={setForkStatusFilter} availableLanguages={availableLanguages} 
                        sortOption={sortOption} onSortOptionChange={setSortOption}
                        listCounts={listCounts}
                        unassignedCount={unassignedProjectsCount}
                      />
                  </div>
                  {layout === 'grid' ? (
                    <ProjectGrid 
                        projects={filteredProjects} 
                        allLists={lists} 
                        repoListMembership={repoListMembership} 
                        onDelete={setRepoToDelete} 
                        onAddToList={onAddRepoToList} 
                        onRemoveFromList={onRemoveFromList} 
                        onClick={handleViewProject} 
                        onShowDiff={(p) => setActiveProjectIdForDiff(p.id)} 
                        onSelectUser={onSelectUser} 
                        activeListColor={activeList ? activeList.color : undefined} 
                        checkingForkStatus={checkingForkStatus} 
                        /* 
                           Disabled automatic grouping by category when viewing 'all' or 'unassigned'.
                           Fulfills request: "Default arrangement -> File Number [Most to fewest] - Not by categories"
                        */
                        isGrouped={activeListId !== 'all' && activeListId !== 'unassigned'} 
                        onIndexProject={onIndexProject}
                        onShowModules={(p) => setActiveProjectIdForModules(p.id)}
                    />
                  ) : (
                    <div className="p-1.5 space-y-1.5">
                      {filteredProjects.map(project => (
                          <ProjectListItem 
                            key={project.id} 
                            project={project} 
                            allLists={lists} 
                            repoListMembership={repoListMembership[project.id] || []} 
                            onDelete={setRepoToDelete} 
                            onAddToList={onAddRepoToList} 
                            onRemoveFromList={onRemoveFromList} 
                            onClick={handleViewProject} 
                            onShowDiff={(p) => setActiveProjectIdForDiff(p.id)} 
                            onSelectUser={onSelectUser} 
                            isCheckingForkStatus={checkingForkStatus.has(project.id)} 
                            onIndexProject={onIndexProject}
                            onShowModules={(p) => setActiveProjectIdForModules(p.id)}
                          />
                      ))}
                    </div>
                  )}
              </main>
          )}

          {activeSubTab === 'users' && <SavedUsersView users={savedUsers} onDeleteUser={onDeleteUser} onSelectUser={onSelectUser} onSyncFollowing={onSyncFollowing} isSyncing={isSyncingFollowing} githubToken={githubToken} githubApiUrl={githubApiUrl} onUpdateUser={onSaveUser} activeSource={activeSource} />}
      </div>
    );
  };

  return (
    <div className="h-full w-full flex flex-col bg-primary text-text-primary overflow-hidden">
        {renderContent()}
        {repoToDelete && <ConfirmationModal isOpen={!!repoToDelete} onClose={() => setRepoToDelete(null)} onConfirm={confirmDeleteRepo} title="Confirm Deletion" message={`Permanently delete "${repoToDelete.name}"?`} />}
        
        {repoForFileTree && repoForFileTree.githubMetadata && <ProjectFileTreeModal 
            project={repoForFileTree} 
            githubToken={githubToken} 
            githubApiUrl={githubApiUrl} 
            onClose={() => setActiveProjectIdForFileTree(null)} 
            onSelectUser={onSelectUser} 
            onIndexProject={onIndexProject} 
            onRefreshProject={onRefreshProject} 
            onProjectUpdate={onProjectUpdate}
            onDelete={() => {
                setRepoToDelete(repoForFileTree);
                setActiveProjectIdForFileTree(null);
            }}
        />}
        
        {repoForDiff && repoForDiff.githubMetadata && <ForkDiffModal
            isOpen={!!repoForDiff}
            onClose={() => setActiveProjectIdForDiff(null)}
            owner={repoForDiff.githubMetadata.owner.login}
            repoName={repoForDiff.name}
            parentRepo={repoForDiff.githubMetadata.parent?.full_name || ''}
            parentUrl={repoForDiff.githubMetadata.parent?.html_url || ''}
            apiUrl={githubApiUrl}
            token={githubToken}
            onDiffLoaded={(diff) => {
                if (onProjectUpdate && repoForDiff.githubMetadata) {
                     onProjectUpdate(repoForDiff.id, {
                         githubMetadata: {
                             ...repoForDiff.githubMetadata,
                             forkDiffDetails: diff
                         }
                     });
                 }
            }}
            onSyncComplete={async (success) => { await onRefreshProject(repoForDiff); }}
            initialDiffData={repoForDiff.githubMetadata.forkDiffDetails}
            defaultBranch={repoForDiff.githubMetadata.defaultBranch}
        />}
        
        {repoForModules && <ModuleListModal project={repoForModules} githubToken={githubToken} githubApiUrl={githubApiUrl} onClose={() => setActiveProjectIdForModules(null)} onIndexProject={onIndexProject} />}
    </div>
  );
}
