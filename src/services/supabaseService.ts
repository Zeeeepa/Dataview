
import { createClient } from '@supabase/supabase-js';
import { Project, ProjectList, SavedUser, ValidationResult, CodeSymbol, ProjectContext, CodeChunk, SemanticSearchResult, AutomationJob } from '../../types';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../../variables';
import { safeStringify, extractErrorMessage } from '../utils/formatters';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Helper to fetch all rows bypassing the 1000 row limit with Retry Logic
const fetchAll = async <T>(table: string, select: string, mapFn?: (item: any) => T): Promise<T[]> => {
    let allData: any[] = [];
    let page = 0;
    const pageSize = 200;
    let hasMore = true;

    while (hasMore) {
        let retries = 3;
        let success = false;
        
        while (retries > 0 && !success) {
            try {
                const { data, error } = await supabase
                    .from(table)
                    .select(select)
                    .range(page * pageSize, (page + 1) * pageSize - 1);

                if (error) {
                    if (error.code === '42P01') return [];
                    if (error.message && (error.message.includes('fetch') || error.message.includes('network') || error.message.includes('upstream'))) {
                        throw new Error(error.message);
                    }
                    throw error;
                }

                if (data && data.length > 0) {
                    allData = [...allData, ...data];
                    if (data.length < pageSize) hasMore = false;
                    else page++;
                } else {
                    hasMore = false;
                }
                success = true;
            } catch (e: any) {
                retries--;
                if (retries === 0) throw e;
                console.warn(`Supabase fetch failed (table: ${table}), retrying...`, e);
                await new Promise(r => setTimeout(r, 1000 * (4 - retries))); 
            }
        }
    }

    return mapFn ? allData.map(mapFn) : allData;
};

const toDbProject = (p: Project) => {
    const idStr = String(p.id);
    const numericId = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
    
    const owner = p.githubMetadata?.owner || { login: 'unknown', avatar_url: '' };

    let language = p.githubMetadata?.language;
    if (!language || language === 'unknown') {
        const topics = p.githubMetadata?.topics || [];
        const potentialLangs = ['typescript', 'javascript', 'python', 'java', 'go', 'rust', 'c++', 'c#', 'php', 'swift'];
        language = topics.find(t => potentialLangs.includes(t.toLowerCase())) || 
                   (p.name.toLowerCase().includes('react') ? 'TypeScript' : 
                    p.name.toLowerCase().includes('python') ? 'Python' : 'unknown');
    }

    return {
        id: numericId,
        name: p.name || 'Unnamed Project',
        full_name: p.githubMetadata?.fullName || p.name || 'unknown/unknown',
        html_url: p.githubMetadata?.htmlUrl || '',
        owner: owner,
        description: p.description || '',
        
        stargazers_count: p.githubMetadata?.stars ?? 0,
        forks_count: p.githubMetadata?.forks ?? 0,
        open_issues_count: p.githubMetadata?.openIssues ?? 0,
        is_private: p.githubMetadata?.isPrivate ?? false,
        is_fork: p.githubMetadata?.isFork ?? false,
        license: p.githubMetadata?.license || null,
        pushed_at: p.githubMetadata?.pushedAt || new Date().toISOString(),
        updated_at: p.githubMetadata?.updatedAt || new Date().toISOString(),
        created_at: p.githubMetadata?.createdAt || p.addedAt || new Date().toISOString(), 
        topics: p.githubMetadata?.topics || [],
        default_branch: p.githubMetadata?.defaultBranch || 'main',
        primary_language: language,
        size_kb: p.githubMetadata?.size || 0,

        fork_parent_full_name: p.githubMetadata?.parent?.full_name || p.githubMetadata?.syncInfo?.parentRepo || null,
        fork_parent_owner: p.githubMetadata?.parent?.owner || null,
        fork_last_checked: p.githubMetadata?.syncInfo?.lastChecked || null,
        fork_commits_behind: p.githubMetadata?.syncInfo?.behindBy ?? 0,
        fork_commits_ahead: p.githubMetadata?.syncInfo?.aheadBy ?? 0,
        fork_sync_status: p.githubMetadata?.syncInfo?.status || 'never_checked',
        fork_diff_details: p.githubMetadata?.forkDiffDetails || null,

        fork_monthly_net_change: p.githubMetadata?.forkMonthlyNetChange || 0,
        fork_monthly_additions: p.githubMetadata?.forkMonthlyAdditions || 0,
        fork_monthly_deletions: p.githubMetadata?.forkMonthlyDeletions || 0,
        fork_monthly_commit_count: p.githubMetadata?.forkMonthlyCommitCount || 0,
        fork_monthly_stats_updated_at: p.githubMetadata?.forkMonthlyStatsUpdatedAt || null,
        fork_upstream_additions: p.githubMetadata?.forkUpstreamAdditions || 0,
        fork_upstream_deletions: p.githubMetadata?.forkUpstreamDeletions || 0,

        sync_settings: p.syncSettings || { autoSyncEnabled: true },
        
        file_count: p.fileCount || 0,
        total_lines_of_code: p.totalLinesOfCode || 0,
        package_file_count: p.packageFileCount || 0,
        package_root_dirs: p.packageRootDirs || [],
        document_count: p.documentCount || 0,
        document_files: p.document_files || [],
        module_count: p.moduleCount || 0,
        module_files: p.moduleFiles || [], 
        recent_line_changes: p.recentLineChanges || 0,
        
        // Advanced structural data
        entrypoints: p.entrypoints || [],
        file_relationships: p.fileRelationships || p.functionFlowHierarchies || {},
        global_variables: p.globalVariables || {},

        // Integrity & Verification
        head_sha: p.githubMetadata?.headSha || null,
        integrity_status: p.githubMetadata?.integrityStatus || 'ok',
        last_verified_at: p.githubMetadata?.lastVerifiedAt || null,

        ai_tags: p.aiTags || [],
        embedding_text: p.embeddingText || '',
        tech_stack: p.techStack || {}, 
        
        file_tree: p.fileTree || null,
        
        gemini_summary: p.githubMetadata?.geminiSummary || null,
        analysis_status: p.githubMetadata?.analysis_status || 'not_analyzed'
    };
};

const fromDbProject = (data: any): Project => {
    const owner = (data.owner && typeof data.owner === 'object' && data.owner.login) 
        ? data.owner 
        : { login: 'unknown', avatar_url: '' };

    return {
        id: `github-${data.id}`,
        name: data.name || 'Unnamed Project',
        description: data.description || '',
        type: 'github',
        addedAt: data.created_at,
        syncSettings: data.sync_settings || { autoSyncEnabled: true },
        
        fileTree: data.file_tree || undefined,
        
        fileCount: data.file_count || 0,
        totalLinesOfCode: data.total_lines_of_code || 0,
        documentCount: data.document_count || 0,
        packageFileCount: data.package_file_count || 0,
        packageRootDirs: data.package_root_dirs || [],
        document_files: data.document_files || [],
        aiTags: data.ai_tags || [],
        embeddingText: data.embedding_text || '',
        techStack: data.tech_stack || {},
        moduleCount: data.module_count || 0,
        moduleFiles: data.module_files || [],
        recentLineChanges: data.recent_line_changes || 0,
        
        // Map new fields
        entrypoints: data.entrypoints || [],
        fileRelationships: data.file_relationships || {},
        functionFlowHierarchies: data.file_relationships || {}, // Legacy alias support
        globalVariables: data.global_variables || {},

        githubMetadata: {
            repoId: data.id,
            fullName: data.full_name || 'unknown/unknown',
            htmlUrl: data.html_url || '',
            owner: owner,
            language: data.primary_language || 'unknown',
            stars: data.stargazers_count || 0,
            forks: data.forks_count || 0,
            openIssues: data.open_issues_count || 0,
            isFork: data.is_fork || false,
            isPrivate: data.is_private || false,
            license: data.license,
            defaultBranch: data.default_branch || 'main',
            createdAt: data.created_at,
            updatedAt: data.updated_at,
            pushedAt: data.pushed_at,
            size: data.size_kb || 0,
            topics: data.topics || [],
            
            parent: (data.is_fork && data.fork_parent_full_name) ? {
                 full_name: data.fork_parent_full_name,
                 html_url: `https://github.com/${data.fork_parent_full_name}`,
                 owner: data.fork_parent_owner || { login: 'unknown', avatar_url: '' }
            } : undefined,
            
            syncInfo: data.is_fork ? {
                needsSync: (data.fork_commits_behind || 0) > 0,
                behindBy: data.fork_commits_behind || 0,
                aheadBy: data.fork_commits_ahead || 0,
                parentRepo: data.fork_parent_full_name || '',
                parentUrl: `https://github.com/${data.fork_parent_full_name}`,
                lastChecked: data.fork_last_checked,
                status: (data.fork_sync_status as any) || 'never_checked'
            } : undefined,
            
            forkDiffDetails: data.fork_diff_details,
            
            forkMonthlyNetChange: data.fork_monthly_net_change || 0,
            forkMonthlyAdditions: data.fork_monthly_additions || 0,
            forkMonthlyDeletions: data.fork_monthly_deletions || 0,
            forkMonthlyCommitCount: data.fork_monthly_commit_count || 0,
            forkMonthlyStatsUpdatedAt: data.fork_monthly_stats_updated_at || null,
            forkUpstreamAdditions: data.fork_upstream_additions || 0,
            forkUpstreamDeletions: data.fork_upstream_deletions || 0,

            headSha: data.head_sha,
            integrityStatus: data.integrity_status || 'ok',
            lastVerifiedAt: data.last_verified_at,

            geminiSummary: data.gemini_summary,
            fileTreeStatus: (data.file_tree && data.file_tree.length > 0) ? 'indexed' : 
                            (data.analysis_status === 'indexed' ? 'indexed' : 'unindexed'),
            analysis_status: (data.analysis_status as any) || 'not_analyzed'
        }
    };
};

export const supabaseService = {
    async getProjects(): Promise<Project[]> {
        // Optimized select: Excludes file_tree and module_files to reduce payload size
        const columns = [
            'id', 'name', 'full_name', 'html_url', 'owner', 'description', 
            'stargazers_count', 'forks_count', 'open_issues_count', 'is_private', 'is_fork', 'license', 
            'pushed_at', 'updated_at', 'created_at', 'topics', 'default_branch', 'primary_language', 'size_kb', 
            'fork_parent_full_name', 'fork_parent_owner', 'fork_last_checked', 'fork_commits_behind', 'fork_commits_ahead', 'fork_sync_status',
            'fork_monthly_net_change', 'fork_monthly_additions', 'fork_monthly_deletions', 'fork_monthly_commit_count', 'fork_monthly_stats_updated_at', 'fork_upstream_additions', 'fork_upstream_deletions',
            'sync_settings', 'file_count', 'total_lines_of_code', 'package_file_count', 'package_root_dirs',
            'document_count', 'document_files', 'ai_tags', 'tech_stack', 'gemini_summary', 'analysis_status', 'module_count', 'recent_line_changes',
            'entrypoints', 'head_sha', 'integrity_status', 'last_verified_at'
        ].join(',');

        return fetchAll('projects', columns, fromDbProject);
    },

    async getProjectFull(projectId: string | number): Promise<Project | null> {
        const idStr = String(projectId);
        const id = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
        const { data, error } = await supabase.from('projects').select('*').eq('id', id).single();
        if (error || !data) return null;
        return fromDbProject(data);
    },

    async getProjectSymbols(projectId: string | number): Promise<CodeSymbol[]> {
        const project = await this.getProjectFull(projectId);
        if (!project) return [];
        const context = await this.getContext(project.githubMetadata?.fullName || project.name);
        if (context && context.symbol_tree_structures) {
            try {
                return JSON.parse(context.symbol_tree_structures);
            } catch (e) {
                console.error("Failed to parse stored symbols", e);
            }
        }
        return [];
    },

    async findProjectByGithubId(githubId: number): Promise<Project | null> {
        return this.getProjectFull(githubId);
    },

    async saveProject(project: Project) {
        const dbProject = toDbProject(project);
        
        // Critical Fix: Do not overwrite existing heavy fields with null if the current project object is "light" (missing these fields)
        if (project.fileTree === undefined) {
            delete (dbProject as any).file_tree;
        }
        if (project.moduleFiles === undefined) {
            delete (dbProject as any).module_files;
        }
        if (project.githubMetadata?.forkDiffDetails === undefined) {
            delete (dbProject as any).fork_diff_details;
        }
        // Protect new advanced fields if they are missing
        if (!project.fileRelationships && !project.functionFlowHierarchies) delete (dbProject as any).file_relationships;
        if (!project.globalVariables) delete (dbProject as any).global_variables;

        const { error } = await supabase.from('projects').upsert(dbProject);
        if (error) throw error;
        await this.syncProjectContext(project);
    },

    async deleteProject(projectId: string | number) {
        if (projectId === undefined || projectId === null) return;
        const idStr = String(projectId);
        const id = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
        const { error } = await supabase.from('projects').delete().eq('id', id);
        if (error) throw error;
    },

    async saveAllProjects(projects: Project[]) {
        const dbProjects = projects.map(p => {
            const dbP = toDbProject(p);
            // Apply same protection for batch saves
            if (p.fileTree === undefined) delete (dbP as any).file_tree;
            if (p.moduleFiles === undefined) delete (dbP as any).module_files;
            if (p.githubMetadata?.forkDiffDetails === undefined) delete (dbP as any).fork_diff_details;
            return dbP;
        });

        const CHUNK_SIZE = 10;
        for (let i = 0; i < dbProjects.length; i += CHUNK_SIZE) {
            const chunk = dbProjects.slice(i, i + CHUNK_SIZE);
            const { error } = await supabase.from('projects').upsert(chunk);
            if (error) throw error;
        }
    },

    async getLists(): Promise<ProjectList[]> {
        const { data, error } = await supabase.from('project_lists').select('*');
        if (error) {
            if (error.code === '42P01') return [];
            throw error;
        }
        return data.map((l: any) => ({ id: l.id, name: l.name, color: l.color, isHidden: l.is_hidden, description: l.description }));
    },

    async createList(list: Omit<ProjectList, 'id'>): Promise<ProjectList> {
        const { data, error } = await supabase.from('project_lists').insert({ name: list.name, color: list.color, description: list.description }).select().single();
        if (error) throw error;
        await this.syncGlobalContext();
        return { id: data.id, name: data.name, color: data.color, isHidden: data.is_hidden, description: data.description };
    },

    async updateList(id: string, updates: Partial<ProjectList>): Promise<ProjectList> {
        const dbUpdates: any = {};
        if (updates.name) dbUpdates.name = updates.name;
        if (updates.color) dbUpdates.color = updates.color;
        if (updates.isHidden !== undefined) dbUpdates.is_hidden = updates.isHidden;
        if (updates.description !== undefined) dbUpdates.description = updates.description;
        const { data, error } = await supabase.from('project_lists').update(dbUpdates).eq('id', id).select().single();
        if (error) throw error;
        await this.syncGlobalContext();
        return { id: data.id, name: data.name, color: data.color, isHidden: data.is_hidden, description: data.description };
    },

    async deleteList(id: string) {
        const { error } = await supabase.from('project_lists').delete().eq('id', id);
        if (error) throw error;
        await this.syncGlobalContext();
    },

    async addProjectToList(projectId: string | number, listId: string) {
        const idStr = String(projectId);
        const numericId = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
        const { error } = await supabase.from('project_list_memberships').insert({ project_id: numericId, list_id: listId });
        if (error) throw error;
        
        const project = await this.getProjectFull(numericId);
        if (project) await this.syncProjectContext(project);
    },

    async addProjectsToList(projectIds: (string | number)[], listId: string) {
        if (projectIds.length === 0) return;
        const rows = projectIds.map(pid => {
            const idStr = String(pid);
            const numericId = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
            return { project_id: numericId, list_id: listId };
        });
        const CHUNK_SIZE = 500;
        for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
            const chunk = rows.slice(i, i + CHUNK_SIZE);
            const { error } = await supabase.from('project_list_memberships').upsert(chunk, { onConflict: 'project_id,list_id', ignoreDuplicates: true });
            if (error) throw error;
        }
    },

    async removeProjectFromList(projectId: string | number, listId: string) {
        const idStr = String(projectId);
        const numericId = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
        const { error } = await supabase.from('project_list_memberships').delete().match({ project_id: numericId, list_id: listId });
        if (error) throw error;
        const project = await this.getProjectFull(numericId);
        if (project) await this.syncProjectContext(project);
    },

    async getRepoListMembership(): Promise<Record<string, string[]>> {
        const data = await fetchAll('project_list_memberships', '*');
        const membership: Record<string, string[]> = {};
        data.forEach((m: any) => {
            const pid = `github-${m.project_id}`;
            if (!membership[pid]) membership[pid] = [];
            membership[pid].push(m.list_id);
        });
        return membership;
    },

    async validateSchema(): Promise<ValidationResult[]> {
        const results: ValidationResult[] = [];
        let retries = 2;
        while(retries >= 0) {
            try {
                const { error } = await supabase.from('projects').select('id').limit(1);
                if (error) {
                     if (error.code === '42P01') { 
                          results.push({ type: 'Table', name: 'projects', status: 'error', message: 'Table "projects" does not exist.', sourceFile: '000_init.txt' });
                          return results;
                     }
                     throw error;
                }
                results.push({ type: 'Connection', name: 'Supabase', status: 'success', message: 'Connected successfully', sourceFile: 'Connection' });
                break;
            } catch (e: any) {
                 if (retries === 0) {
                     results.push({ type: 'Connection', name: 'Supabase', status: 'error', message: e.message, sourceFile: 'Connection' });
                     return results;
                 }
                 retries--;
                 await new Promise(r => setTimeout(r, 1000));
            }
        }
        const { data: schemaDetails, error: rpcError } = await supabase.rpc('get_schema_details');
        if (rpcError) {
            results.push({ type: 'Function', name: 'get_schema_details', status: 'error', message: 'Schema introspection function missing.', details: [rpcError.message], sourceFile: '000_init.txt' });
            return results;
        }
        
        const tables = (schemaDetails as any).tables || [];
        const tableMap = new Map<string, any>(tables.map((t: any) => [t.name, t]));
        
        const criticalTables = ['projects', 'project_lists', 'saved_users', 'contexts', 'code_embeddings', 'automation_queue'];
        criticalTables.forEach(tbl => {
            if (!tableMap.has(tbl)) { 
                results.push({ type: 'Table', name: tbl, status: 'error', message: `Table "${tbl}" is missing.`, sourceFile: '000_init.txt' }); 
            } else { 
                results.push({ type: 'Table', name: tbl, status: 'success', message: `Table "${tbl}" exists.`, sourceFile: '000_init.txt' });
                
                // Deep Column Validation for Key Features
                const cols = tableMap.get(tbl).columns || [];
                const colNames = new Set(cols.map((c: any) => c.name));
                
                if (tbl === 'projects') {
                    const criticalCols = [
                        'module_files', 'module_count', 'recent_line_changes', 
                        'fork_diff_details', 'fork_monthly_net_change', 'file_tree',
                        'entrypoints', 'file_relationships', 'global_variables',
                        'head_sha', 'integrity_status'
                    ];
                    criticalCols.forEach(col => {
                        if (!colNames.has(col)) {
                            results.push({ type: 'Column', name: `${tbl}.${col}`, status: 'error', message: `Missing critical column: ${col}`, sourceFile: '000_init.txt' });
                        }
                    });
                }
                
                if (tbl === 'saved_users') {
                    const criticalCols = ['cached_repos', 'cached_starred', 'last_synced_at'];
                    criticalCols.forEach(col => {
                        if (!colNames.has(col)) {
                            results.push({ type: 'Column', name: `${tbl}.${col}`, status: 'error', message: `Missing critical column: ${col}`, sourceFile: '000_init.txt' });
                        }
                    });
                }
            }
        });
        return results;
    },

    async saveUser(user: SavedUser) {
        const dbUser = { 
            id: user.id, 
            type: user.type, 
            username: user.username, 
            avatar_url: user.avatar_url, 
            profile_url: user.profile_url, 
            metadata: user.metadata || {},
            cached_repos: user.cached_repos || [],
            cached_starred: user.cached_starred || [],
            last_synced_at: user.last_synced_at || new Date().toISOString()
        };
        const { error } = await supabase.from('saved_users').upsert(dbUser, { onConflict: 'type,username' });
        if (error) throw error;
    },

    async saveBatchUsers(users: SavedUser[]) {
        if (users.length === 0) return;
        const dbUsers = users.map(u => ({ 
            id: u.id, 
            type: u.type, 
            username: u.username, 
            avatar_url: u.avatar_url, 
            profile_url: u.profile_url, 
            metadata: u.metadata || {} 
        }));
        
        const CHUNK_SIZE = 50;
        for (let i = 0; i < dbUsers.length; i += CHUNK_SIZE) {
            const chunk = dbUsers.slice(i, i + CHUNK_SIZE);
            const { error } = await supabase.from('saved_users').upsert(chunk, { onConflict: 'type,username' });
            if (error) throw error;
        }
    },

    async deleteUser(id: string) {
        const { error } = await supabase.from('saved_users').delete().eq('id', id);
        if (error) throw error;
    },

    async getSavedUsers(): Promise<SavedUser[]> {
        // Return light versions for list view, omitting heavy cached data
        const { data, error } = await supabase.from('saved_users').select('id, type, username, avatar_url, profile_url, metadata, created_at, last_synced_at');
        if (error) {
            if (error.code === '42P01') return [];
            throw error;
        }
        return data as SavedUser[];
    },

    async getSavedUser(username: string): Promise<SavedUser | null> {
        const { data, error } = await supabase.from('saved_users').select('*').eq('username', username).single();
        if (error || !data) return null;
        return data as SavedUser;
    },

    async getContext(repoName: string): Promise<ProjectContext | null> {
        if (!repoName) return null;
        const { data, error } = await supabase.from('contexts').select('*').eq('repo_full_name', repoName).single();
        if (data) return data;
        const { data: fuzzyData } = await supabase.from('contexts').select('*').ilike('repo_full_name', `%/${repoName}`).limit(1);
        if (fuzzyData && fuzzyData.length > 0) return fuzzyData[0];
        return null;
    },

    async syncGlobalContext() {
        const lists = await this.getLists();
        const categories = lists.map(l => l.name).join(';');
        const { error } = await supabase.from('contexts').upsert({ repo_full_name: '__GLOBAL__', categories, updated_at: new Date().toISOString() });
        if (error) console.error("Failed to sync global context", error);
    },

    async syncProjectContext(project: Project) {
        try {
            const numericId = typeof project.id === 'string' && project.id.startsWith('github-') 
                ? parseInt(project.id.replace('github-', '')) 
                : parseInt(String(project.id));

            const { data: memberships } = await supabase.from('project_list_memberships').select('list_id').eq('project_id', numericId);
            const listIds = memberships?.map(m => m.list_id) || [];
            let categoryNames = '';
            let primaryColor = '';
            if (listIds.length > 0) {
                const { data: lists } = await supabase.from('project_lists').select('name, color').in('id', listIds);
                if (lists) {
                    categoryNames = lists.map(l => l.name).join(';');
                    if (lists.length > 0) primaryColor = lists[0].color;
                }
            }
            const repoName = project.githubMetadata?.fullName || project.name;
            
            const symbolJson = project.symbolIndex ? safeStringify(project.symbolIndex) : '[]';

            const usedVariables = Array.isArray(project.techStack?.usedVariables) 
                ? project.techStack!.usedVariables.join(';') 
                : (typeof project.techStack?.usedVariables === 'string' ? project.techStack.usedVariables : '');

            const contextRow = {
                repo_full_name: repoName,
                categories: categoryNames,
                colour: primaryColor,
                updated_at: new Date().toISOString(),
                file_count: project.fileCount || 0,
                lines_of_code: project.totalLinesOfCode || 0,
                language: project.githubMetadata?.language || '',
                description: project.description || '',
                origin_url: project.githubMetadata?.htmlUrl || '',
                origin_owner: project.githubMetadata?.owner.login || '',
                codebase_tree_structure: safeStringify(project.fileTree),
                symbol_tree_structures: symbolJson, 
                used_variables: usedVariables,
                entrypoints: project.entrypoints?.join(',') || '',
                code_file_contents: project.codeFileContents ? safeStringify(project.codeFileContents) : '{}',
                function_flow_hierarchies: project.functionFlowHierarchies ? safeStringify(project.functionFlowHierarchies) : '{}',
            };
            const { error } = await supabase.from('contexts').upsert(contextRow);
            if (error) console.error(`Failed to sync project context for ${repoName}:`, extractErrorMessage(error));
        } catch (e) {
            console.error(`Exception during context sync for project ${project.id}:`, extractErrorMessage(e));
        }
    },

    // --- Semantic Search & Embeddings Methods ---

    async storeCodeChunks(chunks: CodeChunk[]) {
        if (chunks.length === 0) return;
        
        // Ensure numeric ID
        const dbChunks = chunks.map(c => {
            const numericId = typeof c.projectId === 'string' && c.projectId.startsWith('github-')
                ? parseInt(c.projectId.replace('github-', ''))
                : (typeof c.projectId === 'string' ? parseInt(c.projectId) : c.projectId);
            
            return {
                project_id: numericId,
                file_path: c.filePath,
                chunk_index: c.chunkIndex,
                content: c.content,
                embedding: c.embedding,
                metadata: c.metadata || {}
            };
        });

        // Batch upsert to prevent request limits
        const CHUNK_SIZE = 50;
        for (let i = 0; i < dbChunks.length; i += CHUNK_SIZE) {
            const batch = dbChunks.slice(i, i + CHUNK_SIZE);
            // We use insert for chunks (usually replaced on re-index), simple error handling for now
            const { error } = await supabase.from('code_embeddings').insert(batch);
            if (error) {
                console.error("Failed to store code chunks:", error);
            }
        }
    },

    async deleteProjectChunks(projectId: string | number) {
        const numericId = typeof projectId === 'string' && projectId.startsWith('github-')
            ? parseInt(projectId.replace('github-', ''))
            : (typeof projectId === 'string' ? parseInt(projectId) : projectId);
            
        const { error } = await supabase.from('code_embeddings').delete().eq('project_id', numericId);
        if (error) throw error;
    },

    async searchCodeChunks(queryEmbedding: number[], matchThreshold: number, matchCount: number, filterProjectIds?: (string | number)[]): Promise<SemanticSearchResult[]> {
        let projectIds: number[] | null = null;
        if (filterProjectIds && filterProjectIds.length > 0) {
            projectIds = filterProjectIds.map(id => {
                return typeof id === 'string' && id.startsWith('github-')
                    ? parseInt(id.replace('github-', ''))
                    : (typeof id === 'string' ? parseInt(id) : id as number);
            });
        }

        const { data, error } = await supabase.rpc('match_code_chunks', {
            query_embedding: queryEmbedding,
            match_threshold: matchThreshold,
            match_count: matchCount,
            filter_project_ids: projectIds
        });

        if (error) {
            console.error("Vector search failed:", error);
            return [];
        }

        return data as SemanticSearchResult[];
    },

    // --- Automation Queue Methods ---

    async getPendingJobs(): Promise<AutomationJob[]> {
        const { data, error } = await supabase
            .from('automation_queue')
            .select('*')
            .eq('status', 'pending')
            .order('priority', { ascending: false })
            .order('created_at', { ascending: true })
            .limit(50);
        
        if (error) {
            if (error.code !== '42P01') console.error("Failed to fetch pending jobs", error);
            return [];
        }

        return data.map((row: any) => ({
            id: row.id,
            projectId: `github-${row.project_id}`,
            actionType: row.action_type,
            status: row.status,
            priority: row.priority,
            createdAt: row.created_at
        }));
    },

    async enqueueJob(projectId: string | number, actionType: 'reindex' | 'sync_fork' | 'verify_sha' | 'deep_analysis', priority = 0) {
        const idStr = String(projectId);
        const numericId = idStr.startsWith('github-') ? parseInt(idStr.replace('github-', '')) : parseInt(idStr);
        
        // Prevent duplicate pending jobs for the same project/action
        const { count } = await supabase.from('automation_queue')
            .select('id', { count: 'exact', head: true })
            .eq('project_id', numericId)
            .eq('action_type', actionType)
            .eq('status', 'pending');
            
        if (count && count > 0) return;

        await supabase.from('automation_queue').insert({
            project_id: numericId,
            action_type: actionType,
            priority,
            status: 'pending'
        });
    },

    async updateJobStatus(jobId: string, status: 'processing' | 'completed' | 'failed', log?: string) {
        await supabase.from('automation_queue').update({
            status,
            error_log: log,
            updated_at: new Date().toISOString()
        }).eq('id', jobId);
    },

    getDisplayError(error: any): string {
        if (error?.code === '42P01') return 'Database tables missing. Please run migration script.';
        if (error?.message?.includes('fetch')) return 'Unable to connect to database. Check internet.';
        const extracted = extractErrorMessage(error);
        return extracted !== 'Unknown error' ? extracted : (error?.message || 'An unknown error occurred');
    }
};
