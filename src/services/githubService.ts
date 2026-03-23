
import { SearchParams, SearchGithubRepo, Project, SearchGithubCodeItem, SearchGithubUser, TreeNode, ForkDiffData } from '../../types';

export class GithubApiError extends Error {
    status: number;
    resetTime?: number;
    constructor(message: string, status: number, resetTime?: number) {
        super(message);
        this.status = status;
        this.resetTime = resetTime;
    }
}

// Utility for exponential backoff retries
const fetchWithRetry = async (url: string, options: RequestInit, retries = 3, delay = 1000): Promise<Response> => {
    // Ensure we don't serve stale data from browser cache
    const noCacheOptions = { ...options, cache: 'no-store' as RequestCache };
    
    try {
        const response = await fetch(url, noCacheOptions);
        const isRateLimit = response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
        const isServerError = response.status >= 500 && response.status < 600;

        if (isRateLimit || isServerError) {
            if (retries > 0) {
                const retryAfter = response.headers.get('Retry-After');
                const wait = retryAfter ? parseInt(retryAfter) * 1000 : delay;
                const resetTime = response.headers.get('x-ratelimit-reset');
                const waitTime = (isRateLimit && resetTime) 
                    ? Math.min((parseInt(resetTime) * 1000) - Date.now() + 1000, 60000)
                    : wait;

                if (waitTime > 0) await new Promise(res => setTimeout(res, waitTime));
                return fetchWithRetry(url, options, retries - 1, delay * 2);
            }
        }
        return response;
    } catch (error) {
        if (retries > 0) {
            await new Promise(res => setTimeout(res, delay));
            return fetchWithRetry(url, options, retries - 1, delay * 2);
        }
        throw error;
    }
};

export const validateToken = async (apiUrl: string, token: string) => {
    try {
        const response = await fetch(`${apiUrl}/user`, {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store'
        });
        if (response.ok) {
            const user = await response.json();
            return { success: true, user };
        }
        return { success: false, message: response.statusText };
    } catch (error: any) {
        return { success: false, message: error.message };
    }
};

export const getRepoDetails = async (apiUrl: string, owner: string, repo: string, token: string) => {
    const response = await fetchWithRetry(`${apiUrl}/repos/${owner}/${repo}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
        let msg = 'Failed to fetch repo details';
        try { const json = await response.json(); if (json.message) msg += `: ${json.message}`; } catch {}
        throw new Error(msg);
    }
    return response.json();
};

export const fetchAllUserRepos = async (apiUrl: string, token: string): Promise<SearchGithubRepo[]> => {
    let repos: SearchGithubRepo[] = [];
    let page = 1;
    const affiliation = 'owner,collaborator,organization_member'; 
    while (true) {
        // Add timestamp to prevent any edge-case caching
        const response = await fetchWithRetry(`${apiUrl}/user/repos?per_page=100&page=${page}&affiliation=${affiliation}&_t=${Date.now()}`, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) break;
        const data = await response.json();
        if (!Array.isArray(data) || data.length === 0) break;
        repos = [...repos, ...data];
        page++;
    }
    return repos;
};

export const getCommitsDifference = async (apiUrl: string, owner: string, repo: string, token: string): Promise<ForkDiffData> => {
    const repoDetails = await getRepoDetails(apiUrl, owner, repo, token);
    if (!repoDetails.parent) throw new Error('Not a fork');

    const parentOwner = repoDetails.parent.owner.login;
    const parentRepo = repoDetails.parent.name;
    const defaultBranch = repoDetails.default_branch;

    // Standard comparison: Fork vs Parent (Ahead/Behind status)
    const compareUrlStatus = `${apiUrl}/repos/${parentOwner}/${parentRepo}/compare/${parentOwner}:${defaultBranch}...${owner}:${defaultBranch}`;
    const responseStatus = await fetchWithRetry(compareUrlStatus, {
        headers: { Authorization: `Bearer ${token}` },
    });
    
    if (!responseStatus.ok) {
        if (responseStatus.status === 404) {
             return { aheadBy: 0, behindBy: 0, additions: 0, deletions: 0, commits: [], changedFiles: [], status: 'parent_inaccessible' };
        }
        throw new Error('Failed to fetch fork status');
    }
    const dataStatus = await responseStatus.json();
    const behindBy = dataStatus.behind_by ?? 0;
    const aheadBy = dataStatus.ahead_by ?? 0;

    let aggregateAdditions = 0;
    let aggregateDeletions = 0;
    let commits = [];
    let changedFiles = [];

    // If behind, we fetch the reverse comparison to see EXACTLY what we are missing (additions/deletions from upstream)
    if (behindBy > 0) {
        const reverseUrl = `${apiUrl}/repos/${parentOwner}/${parentRepo}/compare/${owner}:${defaultBranch}...${parentOwner}:${defaultBranch}`;
        const reverseRes = await fetchWithRetry(reverseUrl, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (reverseRes.ok) {
            const reverseData = await reverseRes.json();
            aggregateAdditions = reverseData.files?.reduce((acc: number, f: any) => acc + (f.additions || 0), 0) || 0;
            aggregateDeletions = reverseData.files?.reduce((acc: number, f: any) => acc + (f.deletions || 0), 0) || 0;
            commits = reverseData.commits || [];
            changedFiles = reverseData.files || [];
        }
    } else {
        // If ahead but not behind, show what we've added locally
        aggregateAdditions = dataStatus.files?.reduce((acc: number, f: any) => acc + (f.additions || 0), 0) || 0;
        aggregateDeletions = dataStatus.files?.reduce((acc: number, f: any) => acc + (f.deletions || 0), 0) || 0;
        commits = dataStatus.commits || [];
        changedFiles = dataStatus.files || [];
    }

    return {
        aheadBy,
        behindBy,
        additions: aggregateAdditions,
        deletions: aggregateDeletions,
        commits: commits.map((c: any) => ({
            sha: c.sha,
            message: c.commit?.message || 'No message',
            author: {
                login: c.author?.login || c.commit?.author?.name || 'unknown',
                date: c.commit?.author?.date || c.author?.date || new Date().toISOString()
            },
            html_url: c.html_url
        })),
        changedFiles: changedFiles.map((f: any) => ({
            filename: f.filename,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions,
            changes: f.changes,
            patch: f.patch 
        })),
        status: 'ok',
        parentOpenIssuesCount: repoDetails.parent.open_issues_count,
        parent: {
            full_name: repoDetails.parent.full_name,
            html_url: repoDetails.parent.html_url,
            owner: { login: repoDetails.parent.owner.login, avatar_url: repoDetails.parent.owner.avatar_url }
        }
    };
};

export const syncForkRepo = async (apiUrl: string, owner: string, repo: string, branch: string, token: string) => {
    const response = await fetch(`${apiUrl}/repos/${owner}/${repo}/merge-upstream`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ branch }),
    });
    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || `Sync failed: ${response.status}`);
    }
    return response.json();
};

export const fetchFileTree = async (apiUrl: string, owner: string, repo: string, branch: string, token: string) => {
    let targetBranch = branch;
    let url = `${apiUrl}/repos/${owner}/${repo}/git/trees/${targetBranch}?recursive=1`;
    
    let response = await fetchWithRetry(url, {
        headers: { Authorization: `Bearer ${token}` },
    });

    // Handle 404 or 409: Possible branch mismatch, empty repo, or detached HEAD state
    if (response.status === 404 || response.status === 409) {
        // If 409, it's definitely empty.
        if (response.status === 409) {
             return { tree: [], truncated: false, flatTree: [], sha: '' };
        }

        try {
            const repoDetails = await getRepoDetails(apiUrl, owner, repo, token);
            
            // Case 1: Repo is genuinely empty
            if (repoDetails.size === 0) {
                return { tree: [], truncated: false, flatTree: [], sha: '' };
            }

            // Case 2: Branch mismatch -> Retry with correct default branch
            if (repoDetails.default_branch && repoDetails.default_branch !== branch) {
                targetBranch = repoDetails.default_branch;
                url = `${apiUrl}/repos/${owner}/${repo}/git/trees/${targetBranch}?recursive=1`;
                response = await fetchWithRetry(url, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                
                // If retry with correct branch still fails with 404, assume it's effectively empty/broken
                // to prevent the indexing job from failing entirely.
                if (response.status === 404) {
                     return { tree: [], truncated: false, flatTree: [], sha: '' };
                }
            } else {
                // Case 3: Branch matches but still 404. This happens on new repos with no commits.
                return { tree: [], truncated: false, flatTree: [], sha: '' };
            }
        } catch (e) {
            // Case 4: Cannot fetch details (maybe repo was deleted or token lacks access). 
            console.warn(`Recovery failed for ${owner}/${repo}:`, e);
            const err = e as any;
            if (err.message && (err.message.includes('404') || err.message.includes('Not Found'))) {
                 return { tree: [], truncated: false, flatTree: [], sha: '' };
            }
        }
    }

    if (!response.ok) {
        let errorMessage = response.statusText;
        try {
            const errorJson = await response.json();
            errorMessage = errorJson.message || errorMessage;
        } catch (e) {
            const text = await response.text().catch(() => '');
            if (text) errorMessage = text;
        }
        throw new Error(`Failed to fetch file tree for ${owner}/${repo} (${targetBranch}): ${response.status} ${errorMessage}`);
    }

    const data = await response.json();
    const flatTree = data.tree;
    const tree: TreeNode[] = [];
    const map: Record<string, TreeNode> = {};

    flatTree.forEach((item: any) => {
        const node: TreeNode = { path: item.path, type: item.type, sha: item.sha, size: item.size };
        map[item.path] = node;
        const parts = item.path.split('/');
        if (parts.length === 1) tree.push(node);
        else {
            const parent = map[parts.slice(0, -1).join('/')];
            if (parent) { parent.children = parent.children || []; parent.children.push(node); }
        }
    });

    return { tree, truncated: data.truncated, flatTree, sha: data.sha };
};

export const fetchBatchFileContentGraphQL = async (apiUrl: string, owner: string, repo: string, token: string, paths: string[]): Promise<{path: string, content: string}[]> => {
    if (paths.length === 0) return [];
    const aliasMap: Record<string, string> = {};
    const queries = paths.map((path, index) => {
        const alias = `f${index}`;
        aliasMap[alias] = path;
        return `${alias}: object(expression: "HEAD:${path}") { ... on Blob { text } }`;
    });
    const query = `query { repository(owner: "${owner}", name: "${repo}") { ${queries.join('\n')} } }`;
    try {
        const response = await fetchWithRetry('https://api.github.com/graphql', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ query }),
        });
        if (!response.ok) return [];
        const result = await response.json();
        const repoData = result.data?.repository;
        if (!repoData) return [];
        const contents: {path: string, content: string}[] = [];
        Object.keys(repoData).forEach(alias => {
            const blob = repoData[alias];
            if (blob?.text) contents.push({ path: aliasMap[alias], content: blob.text });
        });
        return contents;
    } catch (e) { return []; }
};

export const fetchCodeFrequency = async (apiUrl: string, owner: string, repo: string, token: string) => {
    const response = await fetch(`${apiUrl}/repos/${owner}/${repo}/stats/code_frequency`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 202) return null;
    return response.ok ? response.json() : null;
};

export const searchCodeInRepos = async (apiUrl: string, token: string, query: string, repos: {fullName: string, id: number}[]) => {
    const repoQualifiers = repos.map(r => `repo:${r.fullName}`).join(' ');
    const q = encodeURIComponent(`${query} ${repoQualifiers}`);
    const response = await fetch(`${apiUrl}/search/code?q=${q}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error('Code search failed');
    const data = await response.json();
    const repoIds = new Set<number>();
    data.items.forEach((item: any) => repoIds.add(item.repository.id));
    return { items: data.items, repoIds };
};

// New optimized global search function
export const searchCodeGlobally = async (apiUrl: string, token: string, query: string, projects: Project[]) => {
    const targets = projects
        .filter(p => p.type === 'github' && p.githubMetadata)
        .map(p => ({ 
            owner: p.githubMetadata!.owner.login, 
            name: p.name,
            fullName: p.githubMetadata!.fullName 
        }));
    
    if (targets.length === 0) return [];

    // Group by owner to optimize queries
    const byOwner: Record<string, string[]> = {};
    targets.forEach(t => {
        if(!byOwner[t.owner]) byOwner[t.owner] = [];
        byOwner[t.owner].push(t.fullName);
    });

    const searchPromises: Promise<any>[] = [];

    for (const owner in byOwner) {
        const repos = byOwner[owner];
        // If an owner has many repos in the list, search the user scope to save URL length.
        // GitHub search limits query length, so listing 50 repos is impossible.
        if (repos.length > 5) {
            const q = `${query} user:${owner}`;
            searchPromises.push(
                fetch(`${apiUrl}/search/code?q=${encodeURIComponent(q)}&per_page=30`, {
                    headers: { Authorization: `Bearer ${token}` }
                }).then(res => res.ok ? res.json().then(d => d.items || []) : [])
            );
        } else {
            const repoQ = repos.map(r => `repo:${r}`).join(' ');
            const q = `${query} ${repoQ}`;
            searchPromises.push(
                fetch(`${apiUrl}/search/code?q=${encodeURIComponent(q)}&per_page=30`, {
                    headers: { Authorization: `Bearer ${token}` }
                }).then(res => res.ok ? res.json().then(d => d.items || []) : [])
            );
        }
    }

    // Run parallel (GitHub rate limits are per authenticated user, usually 30req/min. 
    // If user has >30 organizations this might fail, but that's an edge case. 
    // Adding a slight stagger could help if needed, but Promise.all is mostly fine for <10 requests)
    const resultsNested = await Promise.all(searchPromises);
    const flatResults = resultsNested.flat();

    // Client-side Filter: Ensure result belongs to a project currently in our catalog
    const validFullNames = new Set(targets.map(t => t.fullName));
    
    // De-duplicate items (in case overlap or multiple matches)
    const seenUrls = new Set();
    const uniqueResults: any[] = [];
    
    flatResults.forEach((item: any) => {
        if (item && item.repository && validFullNames.has(item.repository.full_name)) {
            if (!seenUrls.has(item.html_url)) {
                seenUrls.add(item.html_url);
                uniqueResults.push(item);
            }
        }
    });

    return uniqueResults;
};

export const fetchFilesContent = async (apiUrl: string, owner: string, repo: string, token: string, paths: string[]): Promise<{path: string, content: string}[]> => {
    const results: {path: string, content: string}[] = [];
    const BATCH_SIZE = 10;
    
    // Batch processing to respect API limits but ensure we get everything if possible
    for (let i = 0; i < paths.length; i += BATCH_SIZE) {
        const batch = paths.slice(i, i + BATCH_SIZE);
        const promises = batch.map(async (path) => {
            try {
                const response = await fetchWithRetry(`${apiUrl}/repos/${owner}/${repo}/contents/${path}`, {
                    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.v3.raw' }
                });
                if (response.ok) return { path, content: await response.text() };
            } catch (e) {}
            return null;
        });
        const outcomes = await Promise.all(promises);
        results.push(...outcomes.filter((r): r is {path: string, content: string} => r !== null));
        
        // Small delay to be polite if fetching many batches
        if (paths.length > BATCH_SIZE) await new Promise(r => setTimeout(r, 100));
    }
    return results;
};

export const fetchUserRepos = async (apiUrl: string, username: string, token: string): Promise<SearchGithubRepo[]> => {
    const response = await fetch(`${apiUrl}/users/${username}/repos?per_page=100&sort=updated`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
    });
    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Failed to fetch repos: ${response.status} ${errorText}`);
    }
    return response.json();
};

export const fetchUserStarred = async (apiUrl: string, username: string, token: string): Promise<SearchGithubRepo[]> => {
    const response = await fetch(`${apiUrl}/users/${username}/starred?per_page=100`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
    });
    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Failed to fetch starred: ${response.status} ${errorText}`);
    }
    return response.json();
};

export const fetchUserStats = async (apiUrl: string, username: string, token: string) => {
    const res = await fetch(`${apiUrl}/users/${username}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
    });
    if (!res.ok) return { public_repos: 0, total_stars: 0 };
    const data = await res.json();
    return { public_repos: data.public_repos, total_stars: 0, last_active: data.updated_at };
};

export const fetchUserFollowing = async (apiUrl: string, username: string, token: string): Promise<SearchGithubUser[]> => {
    const response = await fetch(`${apiUrl}/users/${username}/following?per_page=100`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
    });
    if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Failed to fetch following for ${username}: ${response.status} ${errorText}`);
    }
    return response.json();
};

export const searchGithub = async (apiUrl: string, params: SearchParams, page: number) => {
    const q = encodeURIComponent(`${params.query} ${params.language ? `language:${params.language}` : ''}`);
    const url = `${apiUrl}/search/${params.searchType}?q=${q}&per_page=${params.limit || 30}&page=${page}&sort=${params.sort || ''}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${params.githubToken}` } });
    if (!response.ok) return { items: [], nextPage: null, stoppedForRateLimit: true, error: 'API Error' };
    const data = await response.json();
    const link = response.headers.get('link');
    const nextPage = link?.includes('rel="next"') ? page + 1 : null;
    return { items: data.items, nextPage, stoppedForRateLimit: false, error: null };
};

export const getRateLimitStatus = async (apiUrl: string, token: string) => {
    const res = await fetch(`${apiUrl}/rate_limit`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    return res.json();
};

export const fetchTrendingRepos = async (apiUrl: string, token: string, range: string, language: string, limit: number, sort: string, query: string, page: number) => {
    const date = new Date();
    if (range === 'week') date.setDate(date.getDate() - 7);
    else if (range === 'month') date.setMonth(date.getMonth() - 1);
    else date.setDate(date.getDate() - 1);
    const q = `created:>${date.toISOString().split('T')[0]} ${language ? `language:${language}` : ''} ${query}`;
    return searchGithub(apiUrl, { query: q, githubToken: token, searchType: 'repositories', limit, sort } as any, page);
};

export const fetchCommit = async (apiUrl: string, owner: string, repo: string, sha: string, token: string) => {
    const res = await fetchWithRetry(`${apiUrl}/repos/${owner}/${repo}/commits/${sha}`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok ? res.json() : null;
};
