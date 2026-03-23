
import { ForkDiffData } from '../types';
import { fetchCommit } from '../services/githubService';

export interface MonthlyForkStats {
    netChange: number;
    additions: number;
    deletions: number;
    commitCount: number;
    updatedAt: string;
}

/**
 * Compute monthly stats from fork diff data.
 * Iterates through recent commits and fetches exact stats if available.
 */
export const calculateExactForkStats = async (
    diff: ForkDiffData | null,
    githubToken: string,
    apiUrl: string,
    owner: string, // Current owner of the repo (or parent if calculating upstream)
    repoName: string
): Promise<MonthlyForkStats | null> => {
    if (!diff || !diff.commits) {
        return null;
    }

    const now = new Date();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    // Filter commits from the last 30 days
    const recentCommits = diff.commits.filter(commit => {
        const dateStr = commit.author?.date;
        if (!dateStr) return false;
        const commitDate = new Date(dateStr);
        return !isNaN(commitDate.getTime()) && commitDate >= thirtyDaysAgo;
    });

    const monthlyCommitCount = recentCommits.length;

    if (monthlyCommitCount === 0) {
        return {
            netChange: 0,
            additions: 0,
            deletions: 0,
            commitCount: 0,
            updatedAt: now.toISOString()
        };
    }

    // Attempt to fetch exact stats for these commits
    // Limit to recent 20 to avoid excessive API calls if there are huge number of commits
    const MAX_COMMITS_TO_FETCH = 20;
    const commitsToFetch = recentCommits.slice(0, MAX_COMMITS_TO_FETCH);

    let totalAdditions = 0;
    let totalDeletions = 0;

    // Use sequential execution to respect API rate limits and avoid abuse triggers
    for (const c of commitsToFetch) {
        try {
            // fetchCommit now uses fetchWithRetry internally
            const details = await fetchCommit(apiUrl, owner, repoName, c.sha, githubToken);
            if (details && details.stats) {
                totalAdditions += details.stats.additions || 0;
                totalDeletions += details.stats.deletions || 0;
            }
            // Small artificial delay between requests to be gentle on the API
            await new Promise(r => setTimeout(r, 150));
        } catch (e) {
            console.warn(`Failed to fetch stats for commit ${c.sha}. Stats may be incomplete.`, e);
            // Continue loop to get partial stats if possible
        }
    }

    // Extrapolate if we capped the fetch
    if (recentCommits.length > MAX_COMMITS_TO_FETCH) {
        const factor = recentCommits.length / MAX_COMMITS_TO_FETCH;
        totalAdditions = Math.round(totalAdditions * factor);
        totalDeletions = Math.round(totalDeletions * factor);
    }

    return {
        netChange: totalAdditions - totalDeletions,
        additions: totalAdditions,
        deletions: totalDeletions,
        commitCount: monthlyCommitCount,
        updatedAt: now.toISOString()
    };
};

/**
 * Update project's monthly stats in the database based on fork diff details
 */
export const updateMonthlyStatsForProject = async (
    project: any,
    supabaseService: any,
    diff: ForkDiffData | null
): Promise<void> => {
    // This function is kept for backward compatibility but might be unused if we calculate async in App.tsx
    // It assumes stats are passed or calculated elsewhere.
    // Use calculateExactForkStats in App.tsx instead.
};
