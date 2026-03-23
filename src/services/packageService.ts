import { PackageResult } from '../types';

const CORS_PROXY = 'https://api.allorigins.win/get?url=';

export const searchNpm = async (query: string): Promise<PackageResult[]> => {
    try {
        const response = await fetch(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(query)}&size=20`);
        if (!response.ok) throw new Error('Failed to fetch NPM results');
        const data = await response.json();
        return data.objects.map((obj: any) => ({
            id: obj.package.name,
            name: obj.package.name,
            description: obj.package.description,
            source: 'npm',
            url: obj.package.links.npm,
            stars: 0,
            downloads: 0,
            updatedAt: obj.package.date,
            author: obj.package.publisher?.username,
            tags: obj.package.keywords
        }));
    } catch (error) {
        console.error('NPM Search Error:', error);
        return [];
    }
};

export const searchPypi = async (query: string): Promise<PackageResult[]> => {
    try {
        const url = `https://pypi.org/search/?q=${encodeURIComponent(query)}&o=-created`;
        const response = await fetch(`${CORS_PROXY}${encodeURIComponent(url)}`);
        if (!response.ok) throw new Error('Failed to fetch PyPI results');
        const data = await response.json();
        const parser = new DOMParser();
        const doc = parser.parseFromString(data.contents, 'text/html');
        const items = Array.from(doc.querySelectorAll('.package-snippet'));
        
        return items.map(item => ({
            id: item.querySelector('.package-snippet__name')?.textContent?.trim() || '',
            name: item.querySelector('.package-snippet__name')?.textContent?.trim() || '',
            description: item.querySelector('.package-snippet__description')?.textContent?.trim() || '',
            source: 'pypi',
            url: `https://pypi.org${item.getAttribute('href')}`,
            updatedAt: item.querySelector('.package-snippet__created time')?.getAttribute('datetime') || undefined,
            tags: []
        }));
    } catch (error) {
        console.error('PyPI Search Error:', error);
        return [];
    }
};

export const searchDockerHub = async (query: string): Promise<PackageResult[]> => {
    try {
        // DockerHub API often requires specific headers or auth, but let's try the public search endpoint via proxy
        // The v2 search API is deprecated, v1 content search is used by the UI
        const url = `https://hub.docker.com/api/content/v1/products/search?q=${encodeURIComponent(query)}&sort=updated_at&page_size=20`;
        const response = await fetch(`${CORS_PROXY}${encodeURIComponent(url)}`);
        if (!response.ok) throw new Error('Failed to fetch DockerHub results');
        const data = await response.json();
        const json = JSON.parse(data.contents);
        
        return json.summaries.map((item: any) => ({
            id: item.name,
            name: item.name,
            description: item.short_description,
            source: 'dockerhub',
            url: `https://hub.docker.com/r/${item.name}`,
            stars: item.star_count,
            downloads: item.pull_count,
            updatedAt: item.updated_at,
            author: item.publisher?.name,
            tags: item.categories?.map((c: any) => c.name) || []
        }));
    } catch (error) {
        console.error('DockerHub Search Error:', error);
        return [];
    }
};

export const searchLibrariesIo = async (query: string): Promise<PackageResult[]> => {
    try {
        const url = `https://libraries.io/search?q=${encodeURIComponent(query)}&sort=created_at`;
        const response = await fetch(`${CORS_PROXY}${encodeURIComponent(url)}`);
        if (!response.ok) throw new Error('Failed to fetch Libraries.io results');
        const data = await response.json();
        const parser = new DOMParser();
        const doc = parser.parseFromString(data.contents, 'text/html');
        const items = Array.from(doc.querySelectorAll('.project'));
        
        return items.map(item => {
            const titleEl = item.querySelector('h5 a');
            const name = titleEl?.textContent?.trim() || '';
            const href = titleEl?.getAttribute('href') || '';
            const description = item.querySelector('.project-description')?.textContent?.trim() || '';
            const meta = item.querySelector('.project-meta');
            const updatedText = meta?.querySelector('time')?.getAttribute('datetime');
            
            return {
                id: name,
                name: name,
                description: description,
                source: 'libraries.io',
                url: `https://libraries.io${href}`,
                updatedAt: updatedText || undefined,
                tags: []
            };
        });
    } catch (error) {
        console.error('Libraries.io Search Error:', error);
        return [];
    }
};
