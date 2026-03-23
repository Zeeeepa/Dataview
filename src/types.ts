
export interface TreeNode {
    path: string;
    type: 'tree' | 'blob';
    sha: string;
    size?: number;
    children?: TreeNode[];
}

export interface CodeSymbol {
    name: string;
    type: string; // function, class, variable, etc.
    details: string; // signature or brief desc
    file?: string;
    startLine?: number;
    endLine?: number;
    complexity?: number;
    docString?: string;
    dependencies?: string[];
}

export interface DeepAnalysisResult {
    tags: string[];
    embeddingPhrases: string[];
    symbols: CodeSymbol[];
    summary: string;
    /**
     * Optional key-value pairs of detected environment variables and their default values
     */
    variableDefaults?: Record<string, string>;
}

export interface ModuleInfo {
    path: string;
    name: string;
    type: string;
    // Added missing properties to match usage in indexing logic
    description?: string;
    dependencies?: string[];
    fileCount?: number;
    loc?: number;
}

export interface ProjectContext {
    repo_full_name: string;
    categories?: string;
    colour?: string;
    updated_at?: string;
    file_count?: number;
    code_file_count?: number;
    doc_file_count?: number;
    lines_of_code?: number;
    language?: string;
    description?: string;
    origin_url?: string;
    entrypoints?: string;
    origin_owner?: string;
    codebase_tree_structure?: string;
    used_variables?: string;
    symbol_tree_structures?: string;
    code_file_contents?: string;
    function_flow_hierarchies?: string;
}

export interface Project {
    id: string; 
    name: string;
    description: string | null;
    type: 'github' | 'local';
    addedAt: string; 
    source?: 'github' | 'npm' | 'pypi' | 'dockerhub' | 'libraries.io';
    githubMetadata?: GithubMetadata;
    syncSettings: ProjectSyncSettings;
    fileTree?: TreeNode[];
    fileCount?: number;
    totalLinesOfCode?: number;
    documentCount?: number;
    aiTags?: string[];
    embeddingText?: string;
    techStack?: Record<string, any>;
    packageFileCount?: number;
    packageRootDirs?: string[];
    document_files?: string[];
    moduleCount?: number; 
    /**
     * List of identified build/dependency modules within the project
     */
    moduleFiles?: ModuleInfo[];
    /**
     * Recent line change count (net) over the last 30 days
     */
    recentLineChanges?: number;
    /**
     * Enriched list of all indexed symbols for context retrieval
     */
    symbolIndex?: CodeSymbol[];
    /**
     * List of entrypoint files (e.g. main.go, index.ts)
     */
    entrypoints?: string[];
    /**
     * Selected content of key code files for context
     */
    codeFileContents?: Record<string, string>;
    /**
     * Map of function calls/dependencies
     */
    functionFlowHierarchies?: Record<string, string[]>;
    /**
     * File relationships (imports/exports graph)
     */
    fileRelationships?: Record<string, string[]>;
    /**
     * Detected global variables
     */
    globalVariables?: Record<string, string>;
}

export interface NpmPackage {
    id: string; // package name
    name: string;
    type: 'npm';
    description: string | null;
    version: string;
    lastPublishedAt: string;
    unpackedSize: number;
    fileCount: number;
    fileTree: TreeNode[];
    fileTreeStatus?: 'indexed' | 'unavailable' | 'error' | 'not_analyzed';
    registryData?: any; 
    repository?: { type: string; url: string };
    maintainers?: { name: string; email: string }[];
    addedAt: string;
}

export type UnifiedProject = Project | NpmPackage;

export interface SavedUser {
    id: string;
    type: 'github' | 'npm' | 'pypi' | 'dockerhub' | 'libraries.io';
    source?: 'github' | 'npm' | 'pypi' | 'dockerhub' | 'libraries.io';
    username: string;
    avatar_url: string;
    profile_url: string;
    metadata?: {
        public_repos?: number;
        total_stars?: number;
        last_active?: string; 
    };
    cached_repos?: SearchGithubRepo[];
    cached_starred?: SearchGithubRepo[];
    last_synced_at?: string;
}

export interface ChangedFile {
    filename: string;
    status: 'added' | 'removed' | 'modified' | 'renamed';
    additions: number;
    deletions: number;
    changes: number;
    patch?: string;
}

export interface ForkDiffData {
    aheadBy: number;
    behindBy: number;
    additions: number;
    deletions: number;
    commits: {
        sha: string;
        message: string;
        author: {
            login: string;
            date: string;
        };
        html_url: string;
    }[];
    changedFiles: ChangedFile[];
    status?: 'ok' | 'parent_inaccessible' | 'error';
    parentOpenIssuesCount?: number;
    parent?: {
        full_name: string;
        html_url: string;
        owner: {
            login: string;
            avatar_url: string;
        };
    };
}

export interface GithubMetadata {
    repoId: number;
    name?: string;
    fullName: string;
    htmlUrl: string;
    owner: {
        login: string;
        avatar_url: string;
    };
    description?: string | null;
    language: string | null;
    stars: number;
    forks: number;
    openIssues: number;
    isFork: boolean;
    parent?: {
        full_name: string;
        html_url: string;
        owner: {
            login: string;
            avatar_url: string;
        };
        description?: string | null;
    };
    source?: {
        id?: number;
        full_name: string;
        html_url: string;
        owner: {
            login: string;
            avatar_url: string;
        };
        stargazers_count?: number;
        description?: string | null;
        open_issues_count?: number;
    };
    fork_parent_full_name?: string;
    fork_commits_behind?: number;
    fork_commits_ahead?: number;
    fork_sync_status?: 'never_checked' | 'pending' | 'ok' | 'parent_inaccessible' | 'error';
    /**
     * Detailed diff information between the fork and its parent repository
     */
    forkDiffDetails?: ForkDiffData | null;
    forkUpstreamAdditions?: number;
    forkUpstreamDeletions?: number;
    forkMonthlyNetChange?: number;
    forkMonthlyAdditions?: number;
    forkMonthlyDeletions?: number;
    forkMonthlyCommitCount?: number;
    forkMonthlyStatsUpdatedAt?: string;
    isPrivate: boolean;
    license: string | null;
    defaultBranch: string;
    createdAt: string;
    updatedAt: string;
    pushedAt: string;
    size: number;
    topics: string[];
    syncInfo?: ForkSyncInfo;
    geminiSummary?: string | null;
    geminiSummaryError?: string | null;
    geminiSummaryStatus?: 'pending' | 'completed' | 'error' | 'none';
    fileTreeStatus?: 'unindexed' | 'indexing' | 'indexed' | 'error' | 'partial';
    analysis_status?: 'not_analyzed' | 'queued' | 'indexing' | 'analyzing' | 'indexed' | 'partial' | 'error' | 'unavailable' | 'unindexed';
    webhookEnabled?: boolean;
    notificationsEnabled?: boolean;
    headSha?: string;
    integrityStatus?: 'ok' | 'stale' | 'corrupt' | 'pending_repair' | 'unknown';
    lastVerifiedAt?: string;
}

export interface ForkSyncInfo {
    needsSync: boolean;
    behindBy: number;
    aheadBy: number;
    parentRepo: string;
    parentUrl: string;
    lastChecked: string;
    status: 'never_checked' | 'pending' | 'ok' | 'parent_inaccessible' | 'error';
    parentOpenIssuesCount?: number;
}

export interface ProjectSyncSettings {
    autoSyncEnabled: boolean;
    lastSync?: string;
    syncInterval?: string;
}

export interface ProjectList {
    id: string;
    name: string;
    color: string;
    isHidden?: boolean;
    description?: string;
}

export interface ChatMessage {
    id: string;
    role: 'user' | 'assistant' | 'system' | 'tool';
    content: string;
    toolCalls?: any;
    toolCallId?: string;
}

export type Priority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type ColumnId = 'todo' | 'inprogress' | 'done' | 'blocked' | 'review';

export interface Task {
    id: string;
    title: string;
    description: string | null;
    priority: Priority;
    column_id: ColumnId;
    tags?: string[];
    createdAt: string;
    updatedAt: string;
}

export type SearchType = 'repositories' | 'code' | 'users' | 'trending';
export type SortOption = 'stars' | 'forks' | 'updated' | 'indexed' | 'followers' | 'repositories' | 'joined' | '';
export type TrendingSortOption = 'stars' | 'forks' | 'help-wanted-issues' | 'created';
export type ProjectSortOption = 
    | 'latest_to_oldest' 
    | 'oldest_to_latest' 
    | 'size_asc' 
    | 'size_desc' 
    | 'files_asc' 
    | 'files_desc'
    | 'name_asc';

export type TrendingDateRange = 'day' | 'week' | 'month';

export interface SearchParams {
    query: string;
    githubToken: string;
    searchType: SearchType;
    source?: ('github' | 'npm' | 'pypi' | 'dockerhub' | 'libraries.io')[] | 'github' | 'npm' | 'pypi' | 'dockerhub' | 'libraries.io';
    sort: SortOption | TrendingSortOption;
    language: string;
    limit: number;
    startDate?: string;
    endDate?: string;
    topics?: string;
    license?: string;
    minStars?: number;
    minForks?: number;
    trendingDateRange: TrendingDateRange;
}

export interface SearchGithubRepo {
    id: number;
    name: string;
    full_name: string;
    html_url: string;
    description: string | null;
    owner: {
        login: string;
        avatar_url: string;
    };
    stargazers_count: number;
    forks_count: number;
    language: string | null;
    created_at: string;
    updated_at: string;
    pushed_at: string;
    size: number;
    license?: { name: string; spdx_id: string } | null;
    fork: boolean;
    open_issues_count: number;
    topics: string[];
    default_branch: string;
    private: boolean;
    parent?: {
        full_name: string;
        html_url: string;
        owner: {
            login: string;
            avatar_url: string;
        };
    };
}

export interface SearchGithubUser {
    id: number;
    login: string;
    avatar_url: string;
    html_url: string;
    public_repos?: number;
}

export interface SearchGithubCodeItem {
    name: string;
    path: string;
    html_url: string;
    repository: SearchGithubRepo;
    text_matches?: {
        fragment: string;
        matches: {
            text: string;
            indices: number[];
        }[];
    }[];
}

export interface PackageResult {
    id: string;
    name: string;
    description: string | null;
    source: 'npm' | 'pypi' | 'dockerhub' | 'libraries.io';
    url: string;
    stars?: number;
    downloads?: number;
    updatedAt?: string;
    author?: string;
    tags?: string[];
}

export type SearchResult = SearchGithubRepo | SearchGithubUser | SearchGithubCodeItem | PackageResult;

export interface GroupedCodeResult {
    repository: SearchGithubRepo;
    files: SearchGithubCodeItem[];
    total_matches: number;
}

export interface SearchHistoryItem {
    id: string;
    query: string;
    type: SearchType;
    timestamp: number;
}

export interface ValidationResult {
  type: 'Connection' | 'Table' | 'View' | 'Function' | 'Policy' | 'Trigger' | 'Enum' | 'Cron Job' | 'Index' | 'Column' | 'Migration File';
  name: string;
  status: 'success' | 'error' | 'warning';
  message: string;
  sourceFile?: string;
  details?: string[];
}

export type IndexingMode = 'basic' | 'enhanced' | 'fork_sync';

export interface QueueItem {
    id: string;
    mode: IndexingMode;
}

export interface CodeChunk {
    projectId: string | number;
    filePath: string;
    chunkIndex: number;
    content: string;
    embedding?: number[];
    metadata?: Record<string, any>;
}

export interface SemanticSearchResult {
    id: number;
    project_id: number;
    file_path: string;
    content: string;
    metadata: any;
    similarity: number;
}

export interface AutomationJob {
    id: string;
    projectId: string;
    actionType: 'reindex' | 'sync_fork' | 'verify_sha' | 'deep_analysis';
    status: 'pending' | 'processing' | 'completed' | 'failed';
    priority: number;
    createdAt: string;
    error_log?: string;
}
