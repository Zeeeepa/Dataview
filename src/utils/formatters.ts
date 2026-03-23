
import { formatDistanceToNow } from 'date-fns';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const formatBytes = (bytes: number, decimals = 1) => {
    if (!bytes || bytes === 0) return '0 MB';
    const k = 1024;
    
    // Force everything to at least MB
    const mbValue = bytes / (k * k);
    const gbValue = bytes / (k * k * k);

    if (gbValue >= 1) {
        return parseFloat(gbValue.toFixed(decimals)) + ' GB';
    }
    
    // Default to MB, even for small values (e.g. 0.1 MB)
    return parseFloat(mbValue.toFixed(decimals)) + ' MB';
}

export const timeAgo = (dateString: string): string => {
    if (!dateString) return '';
    try {
        return formatDistanceToNow(new Date(dateString), { addSuffix: true })
            .replace('about ', '')
            .replace('less than a minute ago', 'just now');
    } catch (e) {
        console.warn("Invalid date for timeAgo:", dateString);
        return '';
    }
}

export const formatNumber = (num: number): string => {
    if (!num) return '0';
    if (num >= 1_000_000) {
        return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
    }
    if (num >= 1000) {
        return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    }
    return num.toString();
};

export const safeStringify = (obj: any): string => {
    if (obj === undefined || obj === null) return '[]';
    // Check for Event/Element before JSON.stringify to avoid potential crashes in older browsers/environments
    if (obj instanceof Element || (obj.nodeType && obj.nodeName)) return '[DOM Object]';
    if (obj.nativeEvent || (obj.constructor && obj.constructor.name && String(obj.constructor.name).includes('Event'))) return '[Event]';

    try {
        const cache = new Set();
        const json = JSON.stringify(obj, (key, value) => {
            if (typeof value === 'object' && value !== null) {
                // Hard guard against DOM nodes and React internals
                // Robust check for constructor name to avoid crashes if 'constructor' is a non-function property
                let cName = '';
                try {
                    cName = (value.constructor && value.constructor.name) ? String(value.constructor.name) : '';
                } catch (e) {
                    cName = '';
                }

                if (cName.includes('Element') || cName.includes('HTML') || cName.includes('Node') || cName.includes('Event') || cName.includes('Synthetic') || cName === 'Window') {
                    return '[DOM/Event Object]';
                }
                
                // Specific check for React Fiber nodes and circular refs
                if (key.includes('__reactFiber') || key === 'stateNode' || key.includes('__reactInternal')) {
                     return undefined;
                }

                if (cache.has(value)) {
                    return;
                }
                cache.add(value);
            }
            return value;
        });
        cache.clear(); 
        return json ? json.substring(0, 20000) : '[]'; 
    } catch (e) {
        console.warn("Failed to stringify object", e);
        return String(obj);
    }
};

export const extractErrorMessage = (error: any): string => {
    if (!error) return 'Unknown error';
    
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    
    if (typeof error === 'object') {
        if (error.message) return String(error.message);
        if (error.error_description) return String(error.error_description);
        
        if (error.error) {
            if (typeof error.error === 'string') return error.error;
            if (typeof error.error === 'object' && error.error.message) return String(error.error.message);
            return extractErrorMessage(error.error);
        }
        
        if (error.code && error.details) return `Error ${error.code}: ${error.details}`;
        
        try {
            const str = safeStringify(error);
            if (str === '{}' || str === '[]') return 'Unknown Error Object';
            return str;
        } catch {
            return 'Unknown Error (Unstringifiable)';
        }
    }
    
    return String(error);
};

// Helper to chunk text for vector embeddings
export const chunkText = (text: string, maxChunkSize: number = 1000): string[] => {
    if (!text) return [];
    if (text.length <= maxChunkSize) return [text];
    
    const chunks: string[] = [];
    let currentChunk = '';
    
    // Split by lines to preserve code structure where possible
    const lines = text.split('\n');
    
    for (const line of lines) {
        if ((currentChunk.length + line.length) > maxChunkSize) {
            if (currentChunk) chunks.push(currentChunk);
            currentChunk = line + '\n';
        } else {
            currentChunk += line + '\n';
        }
    }
    
    if (currentChunk) chunks.push(currentChunk);
    return chunks;
};
