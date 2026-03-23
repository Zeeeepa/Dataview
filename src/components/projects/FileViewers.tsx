
import React, { useState, useEffect, useRef } from 'react';
import { Project } from '../../../types';
import { LoadingSpinner } from '../Shared';
// @ts-ignore
import { marked } from 'marked';

// --- ReadmeViewer ---
interface ReadmeViewerProps {
    project: Project;
    githubToken: string;
    githubApiUrl: string;
}

export const ReadmeViewer: React.FC<ReadmeViewerProps> = ({ project, githubToken, githubApiUrl }) => {
    const [content, setContent] = useState<string>('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const loadReadme = async () => {
            if (!project.githubMetadata) return;
            setLoading(true);
            try {
                // Fetch README explicitly using GitHub API standard endpoint for it
                const response = await fetch(`${githubApiUrl}/repos/${project.githubMetadata.owner.login}/${project.name}/readme`, {
                    headers: { Authorization: `Bearer ${githubToken}`, Accept: 'application/vnd.github.v3.raw' }
                });
                if (!response.ok) throw new Error('No README found');
                const text = await response.text();
                
                // Rewrite relative image paths to absolute GitHub raw URLs
                const baseUrl = `https://raw.githubusercontent.com/${project.githubMetadata.owner.login}/${project.name}/${project.githubMetadata.defaultBranch || 'main'}`;
                
                // Basic regex replacement for ![alt](path) where path doesn't start with http
                const fixedText = text.replace(/!\[(.*?)\]\((?!http)(.*?)\)/g, (match, alt, path) => {
                     // remove leading ./ if present
                     const cleanPath = path.trim().replace(/^\.\//, '');
                     return `![${alt}](${baseUrl}/${cleanPath})`;
                });
                
                // Also handle HTML <img> tags with relative src
                 const fixedHtmlText = fixedText.replace(/<img(.*?)src=["'](?!http)(.*?)["'](.*?)>/g, (match, pre, src, post) => {
                     const cleanSrc = src.trim().replace(/^\.\//, '');
                     return `<img${pre}src="${baseUrl}/${cleanSrc}"${post}>`;
                });

                const html = await marked.parse(fixedHtmlText);
                setContent(html);
            } catch (err: any) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        };
        loadReadme();
    }, [project, githubToken, githubApiUrl]);

    if (loading) return <div className="p-8 flex justify-center"><LoadingSpinner /></div>;
    if (error) return <div className="p-8 text-text-secondary text-center">No README available.</div>;

    return (
        <div className="readme-content p-6 max-w-4xl mx-auto text-text-primary" dangerouslySetInnerHTML={{ __html: content }} />
    );
};

// --- CodeViewer ---
interface CodeViewerProps {
    project: Project;
    filePath: string;
    githubToken: string;
    githubApiUrl: string;
}

const KNOWN_LANGUAGES = new Set([
    'javascript', 'typescript', 'python', 'java', 'c', 'cpp', 'csharp', 'go', 'rust', 'php', 'ruby', 'swift', 'kotlin',
    'html', 'css', 'json', 'yaml', 'xml', 'markdown', 'sql', 'bash', 'shell', 'dockerfile', 'plaintext', 'txt'
]);

export const CodeViewer: React.FC<CodeViewerProps> = ({ project, filePath, githubToken, githubApiUrl }) => {
    const [content, setContent] = useState<string>('');
    const [loading, setLoading] = useState(false);
    const codeRef = useRef<HTMLElement>(null);

    useEffect(() => {
        const loadFile = async () => {
            if (!project.githubMetadata) return;
            setLoading(true);
            try {
                 const response = await fetch(`${githubApiUrl}/repos/${project.githubMetadata.owner.login}/${project.name}/contents/${filePath}`, {
                    headers: { Authorization: `Bearer ${githubToken}`, Accept: 'application/vnd.github.v3.raw' }
                });
                if (!response.ok) throw new Error('Failed to load file');
                const text = await response.text();
                setContent(text);
            } catch (err) {
                setContent('Error loading file content. This might be a binary file.');
            } finally {
                setLoading(false);
            }
        };
        loadFile();
    }, [project, filePath, githubToken, githubApiUrl]);

    useEffect(() => {
        if (!loading && codeRef.current && content) {
            try {
                if ((window as any).hljs) {
                    (window as any).hljs.highlightElement(codeRef.current);
                }
            } catch (e) {
                console.warn("Highlight.js failed to highlight element", e);
            }
        }
    }, [content, loading]);

    if (loading) return <div className="p-8 flex justify-center"><LoadingSpinner /></div>;

    const lines = content.split('\n');
    let ext = filePath.split('.').pop()?.toLowerCase() || 'txt';
    
    // Normalize language class for highlight.js
    if (ext === 'ts' || ext === 'tsx') ext = 'typescript';
    if (ext === 'js' || ext === 'jsx' || ext === 'mjs' || ext === 'cjs') ext = 'javascript';
    if (filePath.includes('devcontainer') || ext === 'jsonc') ext = 'json';
    if (ext === 'md' || ext === 'markdown') ext = 'markdown';
    if (ext === 'py') ext = 'python';
    if (ext === 'yml') ext = 'yaml';
    if (ext === 'sh' || ext === 'bash') ext = 'bash';

    // Fallback for unknown or excessively long extensions
    if (!KNOWN_LANGUAGES.has(ext)) {
        ext = 'plaintext';
    }

    return (
        <div className="p-4 overflow-x-auto text-sm">
            <div className="flex font-mono">
                <div className="flex-none w-10 text-right pr-4 text-text-secondary select-none opacity-50">
                    {lines.map((_, i) => <div key={i} className="h-5">{i + 1}</div>)}
                </div>
                <pre className="flex-1 overflow-visible">
                    <code ref={codeRef} className={`language-${ext} block bg-transparent p-0`}>
                        {content}
                    </code>
                </pre>
            </div>
        </div>
    );
};
