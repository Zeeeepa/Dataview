
import { GoogleGenAI } from "@google/genai";
import { Project, ProjectList, ChatMessage, DeepAnalysisResult, CodeSymbol, ProjectContext, TreeNode } from '../../types';
import { supabaseService } from './supabaseService';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// Utility to safely parse JSON from AI
const safeJsonParse = (text: string) => {
    try {
        let cleanJson = text.replace(/```json\n?|\n?```/g, '').trim();
        const firstOpen = cleanJson.indexOf('{');
        const firstArray = cleanJson.indexOf('[');
        let start = -1;
        if (firstOpen !== -1 && firstArray !== -1) start = Math.min(firstOpen, firstArray);
        else if (firstOpen !== -1) start = firstOpen;
        else if (firstArray !== -1) start = firstArray;

        if (start !== -1) {
            const lastClose = cleanJson.lastIndexOf(cleanJson[start] === '{' ? '}' : ']');
            if (lastClose !== -1) {
                cleanJson = cleanJson.substring(start, lastClose + 1);
            }
        }
        return JSON.parse(cleanJson);
    } catch (e) {
        console.error("AI JSON Parse Error", e, text);
        return null;
    }
};

// --- Embeddings Generation ---

export const generateEmbedding = async (text: string): Promise<number[] | null> => {
    try {
        const response = await ai.models.embedContent({
            model: "text-embedding-004",
            contents: [{ parts: [{ text }] }]
        });
        return response.embeddings?.[0]?.values || null;
    } catch (e) {
        console.error("Embedding generation failed", e);
        return null;
    }
};

// --- Swarm / Parallel Execution Engine ---

export interface SwarmTask {
    projectId: string;
    prompt: string;
    targetFile?: string;
    contextScheme?: string; // e.g., "Return a JSON object with { 'usesAuth': boolean, 'authMethod': string }"
}

export interface SwarmResult {
    projectId: string;
    projectName: string;
    result: string;
    structuredData?: any;
    error?: string;
}

export const runSwarmAnalysis = async (
    tasks: SwarmTask[], 
    projects: Project[],
    getFileContentCallback?: (projectId: string, path: string) => Promise<string | null>
): Promise<SwarmResult[]> => {
    const BATCH_SIZE = 5;
    const results: SwarmResult[] = [];

    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
        const batch = tasks.slice(i, i + BATCH_SIZE);
        const batchPromises = batch.map(async (task) => {
            const project = projects.find(p => p.id === task.projectId);
            if (!project) return { projectId: task.projectId, projectName: 'Unknown', result: '', error: 'Project not found' };

            let contextText = `Project: ${project.name}\nDescription: ${project.description || 'N/A'}`;
            
            // Priority 1: Direct File Access for high-precision context
            let specificFileContent = null;
            if (task.targetFile && getFileContentCallback) {
                try {
                    specificFileContent = await getFileContentCallback(task.projectId, task.targetFile);
                } catch (e) {
                    console.warn(`Swarm: File ${task.targetFile} missing for ${project.name}`);
                }
            }

            if (specificFileContent) {
                contextText += `\n\n--- FILE CONTENT (${task.targetFile}) ---\n${specificFileContent.substring(0, 12000)}`;
            } else {
                // Priority 2: Knowledge Base Fallback
                try {
                    const contextData = await supabaseService.getContext(project.githubMetadata?.fullName || project.name);
                    if (contextData) {
                        contextText += `\nLines of Code: ${contextData.lines_of_code}\nPrimary Tech: ${contextData.language}`;
                        if (contextData.symbol_tree_structures) {
                            contextText += `\nIndex Summary: ${contextData.symbol_tree_structures.substring(0, 3000)}`;
                        }
                    }
                } catch (e) {}
            }

            const systemInstruction = `### SUB-AGENT MISSION
Project: ${project.name}
Mission: ${task.prompt}

### CONTEXT
${contextText}

${task.contextScheme ? `### REQUIRED OUTPUT SCHEME\n${task.contextScheme}\nReturn the data strictly in the requested JSON format.` : '### OUTPUT\nBe technical, accurate, and brief.'}`;

            try {
                const response = await ai.models.generateContent({
                    model: 'gemini-3-flash-preview',
                    contents: 'Analyze the provided context based on your mission.',
                    config: { systemInstruction }
                });
                
                const textResult = response.text || '';
                return { 
                    projectId: task.projectId, 
                    projectName: project.name, 
                    result: textResult,
                    structuredData: task.contextScheme ? safeJsonParse(textResult) : null
                };
            } catch (e: any) {
                return { projectId: task.projectId, projectName: project.name, result: '', error: e.message };
            }
        });

        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);
    }

    return results;
};

// --- Lead Architect Logic ---

export const getAiChatResponse = async (
    messages: ChatMessage[], 
    projects: Project[], 
    lists: ProjectList[], 
    membership: Record<string, string[]>
) => {
    // Light inventory for the system prompt
    const projectCount = projects.length;
    
    const systemInstruction = `You are "GitCatalog Lead Architect". You manage a catalog of ${projectCount} repositories.

    ### CAPABILITIES
    1. **Data Retrieval**: You can look up detailed project stats, symbols (functions/classes), and dependencies.
    2. **Orchestration**: You can deploy "swarm" agents to analyze multiple files across projects in parallel.
    3. **Management**: You can create lists and organize projects.
    4. **Search & Discovery**: 
       - **Metadata Search**: Search project names, topics, descriptions (use 'search_catalog').
       - **Keyword Code Search**: Search for specific code strings across ALL files using GitHub API (use 'search_all_code').
       - **Semantic Knowledge Base**: Search for concepts, logic, or "how-to" implementations across indexed projects using vector search (use 'search_knowledge_base').

    ### YOUR OPERATIONAL PROTOCOL
    1. **Identify Scope**: Determine if the user's request applies to one project, a list, or the whole catalog.
    2. **Gather Intelligence**:
       - If asking "What does project X do?": Call 'get_project_overview'.
       - If asking "Find projects that use Kubernetes" (checking implementation): Call 'search_all_code' with "kubernetes" OR 'search_knowledge_base' with "kubernetes configuration".
       - If asking "How is authentication handled in X?": Call 'search_knowledge_base' with query "authentication logic" and project ID X.
       - If asking "Where is variable API_KEY used?": Call 'search_all_code' with "API_KEY".
       - If asking "List ALL projects" (no filter): Call 'list_projects'.
    3. **Consolidation**: Synthesize tool outputs into a clear, technical summary.`;

    const tools = [{
        functionDeclarations: [
            {
                name: 'create_list',
                description: 'Create a new project list / category.',
                parameters: {
                    type: 'OBJECT',
                    properties: { listName: { type: 'STRING' } },
                    required: ['listName']
                }
            },
            {
                name: 'list_projects',
                description: 'Get a full list of all available projects. NOTE: If the catalog is large, this may be truncated. Prefer search_catalog for specific queries.',
                parameters: {
                    type: 'OBJECT',
                    properties: {},
                }
            },
            {
                name: 'search_catalog',
                description: 'Search the project catalog using keywords or criteria (e.g., "kubernetes", "python", "machine learning"). Returns a list of matching project IDs and metadata. Searches NAMES and DESCRIPTIONS.',
                parameters: {
                    type: 'OBJECT',
                    properties: { 
                        query: { type: 'STRING', description: 'The search term or keyword.' } 
                    },
                    required: ['query']
                }
            },
            {
                name: 'search_all_code',
                description: 'Search for EXACT text, code snippets, or patterns inside source files across ALL projects using GitHub API. Best for finding specific variable names, imports, or TODOs.',
                parameters: {
                    type: 'OBJECT',
                    properties: { 
                        query: { type: 'STRING', description: 'The code or text to search for.' } 
                    },
                    required: ['query']
                }
            },
            {
                name: 'search_knowledge_base',
                description: 'Perform a SEMANTIC search across the codebase. Use this to answer "how", "why", or conceptual questions about code implementation. Finds relevant code even if exact keywords differ.',
                parameters: {
                    type: 'OBJECT',
                    properties: {
                        query: { type: 'STRING', description: 'The natural language query (e.g. "how is auth handled").' },
                        projectIds: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Optional list of project IDs to restrict the search to.' }
                    },
                    required: ['query']
                }
            },
            {
                name: 'get_project_overview',
                description: 'Get detailed metadata, deep context (AI summary), stats, and integrity status for a specific project.',
                parameters: {
                    type: 'OBJECT',
                    properties: { projectId: { type: 'STRING' } },
                    required: ['projectId']
                }
            },
            {
                name: 'get_project_symbols',
                description: 'Retrieve the indexed code symbols (functions, classes, interfaces) to understand the project structure.',
                parameters: {
                    type: 'OBJECT',
                    properties: { projectId: { type: 'STRING' } },
                    required: ['projectId']
                }
            },
            {
                name: 'get_project_modules',
                description: 'Get the list of modules, packages, and dependencies defined in the project.',
                parameters: {
                    type: 'OBJECT',
                    properties: { projectId: { type: 'STRING' } },
                    required: ['projectId']
                }
            },
            {
                name: 'read_file_content',
                description: 'Read the raw content of a file in a project.',
                parameters: {
                    type: 'OBJECT',
                    properties: {
                        projectId: { type: 'STRING' },
                        filePath: { type: 'STRING' }
                    },
                    required: ['projectId', 'filePath']
                }
            },
            {
                name: 'run_swarm_analysis',
                description: 'Deploy sub-agents to analyze multiple projects in parallel. Use this for broad queries across many projects.',
                parameters: {
                    type: 'OBJECT',
                    properties: {
                        projectIds: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Projects to investigate.' },
                        analysisPrompt: { type: 'STRING', description: 'What the sub-agent should look for.' },
                        targetFile: { type: 'STRING', description: 'Optional specific file to read.' },
                        contextScheme: { type: 'STRING', description: 'Optional JSON schema for structured results.' }
                    },
                    required: ['projectIds', 'analysisPrompt']
                }
            }
        ]
    }];

    const contents = messages.map(m => {
        if (m.role === 'tool') {
            return {
                role: 'tool',
                parts: m.toolCalls?.map((tc: any) => ({
                    functionResponse: {
                        name: tc.name,
                        response: { content: m.content }
                    }
                })) || []
            };
        }
        const parts: any[] = [];
        if (m.content) parts.push({ text: m.content });
        if (m.toolCalls) {
            m.toolCalls.forEach((tc: any) => {
                parts.push({ functionCall: { name: tc.name, args: tc.args } });
            });
        }
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
    });

    const response = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: contents as any,
        config: { 
            tools: tools as any,
            systemInstruction: systemInstruction
        }
    });

    return {
        text: response.text || "",
        functionCalls: response.functionCalls
    };
};

export const getProjectChatResponse = async (
    messages: ChatMessage[],
    project: Project,
    symbols: CodeSymbol[],
    contextData?: ProjectContext | null,
    fileTree?: TreeNode[]
) => {
    const summary = project.githubMetadata?.geminiSummary || 'No summary available.';
    const systemInstruction = `Analyze project: ${project.name}. Description: ${project.description}. Summary: ${summary}.
    
    If asked about deployment, build, or running the project:
    1. Read 'README.md' first.
    2. Read 'package.json' (if JS/TS) or 'pyproject.toml' (if Python) or 'Makefile' to check scripts and dependencies.
    3. Look for 'Dockerfile' or 'docker-compose.yml'.
    
    Use 'read_file_content' to inspect these files.`;
    
    const tools = [{
        functionDeclarations: [
            {
                name: 'read_file_content',
                description: 'Read file content.',
                parameters: {
                    type: 'OBJECT',
                    properties: { filePath: { type: 'STRING' } },
                    required: ['filePath']
                }
            }
        ]
    }];

    const contents = messages.map(m => {
        if (m.role === 'tool') {
            return {
                role: 'tool',
                parts: m.toolCalls?.map((tc: any) => ({
                    functionResponse: { name: tc.name, response: { content: m.content } }
                })) || []
            };
        }
        const parts: any[] = [];
        if (m.content) parts.push({ text: m.content });
        if (m.toolCalls) {
            m.toolCalls.forEach((tc: any) => {
                parts.push({ functionCall: { name: tc.name, args: tc.args } });
            });
        }
        return { role: m.role === 'assistant' ? 'model' : 'user', parts };
    });

    const response = await ai.models.generateContent({
        model: 'gemini-3-pro-preview',
        contents: contents as any,
        config: { 
            tools: tools as any,
            systemInstruction: systemInstruction
        }
    });
    
    return { text: response.text || "", functionCalls: response.functionCalls };
};

export const performDeepCodeAnalysis = async (projectName: string, fileContents: { path: string, content: string }[]): Promise<DeepAnalysisResult | null> => {
    if (fileContents.length === 0) return null;
    const filesText = fileContents.map(f => `--- File: ${f.path} ---\n${f.content.substring(0, 5000)}`).join('\n\n');
    const systemInstruction = `Analyze: "${projectName}". JSON only: { "tags": [], "embeddingPhrases": [], "symbols": [], "summary": "", "variableDefaults": {} }. Files:\n${filesText}`;
    try {
        const response = await ai.models.generateContent({
            model: 'gemini-3-pro-preview',
            contents: 'Perform deep analysis on the provided source code files and return the requested JSON schema.',
            config: { 
                responseMimeType: "application/json",
                systemInstruction: systemInstruction
            }
        });
        return safeJsonParse(response.text || '');
    } catch (e) { return null; }
};

export const generateSetupScript = async (project: Project, variables: Record<string, string>): Promise<string> => {
    const systemInstruction = `Setup script for "${project.name}". Vars: ${JSON.stringify(variables)}. Code only.`;
    try {
        const response = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: 'Generate a setup bash script for this project.',
            config: { systemInstruction }
        });
        return (response.text || '').replace(/```bash|```/g, '').trim();
    } catch (e: any) { return `# Error: ${e.message}`; }
};

export const generateDataFlowGraph = async (project: Project): Promise<string> => {
    const systemInstruction = `Mermaid.js TD graph for "${project.name}". Alphanumeric IDs. Code only.`;
    try {
        const response = await ai.models.generateContent({
            model: 'gemini-3-flash-preview',
            contents: 'Generate a Mermaid.js flowchart representing the project architecture.',
            config: { systemInstruction }
        });
        return (response.text || '').replace(/```mermaid|```/g, '').trim();
    } catch (e: any) { return `graph TD; Error;`; }
};
