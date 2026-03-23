
import { fetchBatchFileContentGraphQL } from '../services/githubService';

/**
 * Proper LOC Calculation Engine
 * 1. Filter for code-only files
 * 2. Sample major files via GraphQL to get actual line counts
 * 3. Calculate accurate density (bytes per line)
 * 4. Extrapolate for the rest of the tree
 */
export const computeTotalLinesOfCode = async (
    apiUrl: string,
    owner: string,
    repo: string,
    token: string,
    flatTree: any[]
): Promise<number> => {
    if (!flatTree || !Array.isArray(flatTree) || flatTree.length === 0) return 0;

    const codeExtensions = new Set([
        '.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.go', '.rs', '.cpp', '.c', '.h', '.hpp',
        '.cs', '.php', '.rb', '.swift', '.kt', '.sql', '.html', '.css', '.vue', '.svelte', '.dart'
    ]);

    const codeFiles = flatTree.filter(item => {
        if (item.type !== 'blob' || !item.path || !item.size) return false;
        const ext = '.' + item.path.split('.').pop()?.toLowerCase();
        return codeExtensions.has(ext);
    });

    if (codeFiles.length === 0) return 0;

    // Sample the top 40 files to get real metrics
    const SAMPLE_SIZE = 40;
    const sortedByImportance = [...codeFiles].sort((a, b) => b.size - a.size);
    const samples = sortedByImportance.slice(0, SAMPLE_SIZE);
    
    let sampledLines = 0;
    let sampledBytes = 0;

    try {
        const paths = samples.map(f => f.path);
        const contents = await fetchBatchFileContentGraphQL(apiUrl, owner, repo, token, paths);
        
        contents.forEach(file => {
            const lines = file.content.split(/\r?\n/).length;
            sampledLines += lines;
            const originalFile = samples.find(s => s.path === file.path);
            if (originalFile) sampledBytes += originalFile.size;
        });
    } catch (e) {
        console.warn("LOC Sampling failed, falling back to heuristic", e);
    }

    // Determine Density (Bytes per line)
    // Heuristic default: 35 bytes/line
    const bytesPerLine = (sampledBytes > 0 && sampledLines > 0) 
        ? (sampledBytes / sampledLines) 
        : 35;

    const totalCodeBytes = codeFiles.reduce((acc, f) => acc + (f.size || 0), 0);
    return Math.round(totalCodeBytes / bytesPerLine);
};

export const estimateLOCFromTree = (flatTree: any[]): number => {
    // Basic heuristic used for instantaneous previews before indexing
    return flatTree.reduce((acc, item) => {
        if (item.type === 'blob' && item.size) {
            return acc + Math.floor(item.size / 38);
        }
        return acc;
    }, 0);
};
