
import { CodeSymbol } from '../types';

// URLs for Tree-sitter WASM modules (hosted on CDNs compatible with web-tree-sitter)
// Priority: JsDelivr (faster/stable), fallback to Unpkg
const BASE_LANG_URLS = [
    'https://cdn.jsdelivr.net/npm/tree-sitter-wasms@latest/out',
    'https://unpkg.com/tree-sitter-wasms@latest/out'
];

const LANGUAGE_MAP: Record<string, string> = {
    'typescript': 'tree-sitter-typescript.wasm',
    'tsx': 'tree-sitter-tsx.wasm',
    'javascript': 'tree-sitter-javascript.wasm',
    'python': 'tree-sitter-python.wasm',
    'go': 'tree-sitter-go.wasm',
    'rust': 'tree-sitter-rust.wasm',
    'java': 'tree-sitter-java.wasm',
    'c': 'tree-sitter-c.wasm',
    'cpp': 'tree-sitter-cpp.wasm',
};

// Map file extensions to language keys
const EXT_MAP: Record<string, string> = {
    'ts': 'typescript', 'tsx': 'tsx', 'js': 'javascript', 'jsx': 'javascript',
    'py': 'python', 'go': 'go', 'rs': 'rust', 'java': 'java', 'c': 'c', 'cpp': 'cpp', 'h': 'c', 'hpp': 'cpp'
};

// Define a minimal interface for the syntax node to satisfy the traversal logic
interface SyntaxNode {
    type: string;
    startPosition: { row: number; column: number };
    endPosition: { row: number; column: number };
    text: string;
    childCount: number;
    child: (index: number) => SyntaxNode | null;
    childForFieldName: (name: string) => SyntaxNode | null;
    children: SyntaxNode[];
    descendantsOfType: (types: string | string[]) => SyntaxNode[];
    previousSibling: SyntaxNode | null; // Important for comment extraction
}

class TreeSitterService {
    private isInitialized = false;
    private languages: Record<string, any> = {};
    private parser: any | null = null;
    private ParserClass: any | null = null;

    async init() {
        if (this.isInitialized) return;
        
        try {
            // Dynamic import to prevent top-level crashes if WASM/FS fails
            const importedModule = await import('web-tree-sitter');
            
            // Robustly handle different export structures from ES modules
            this.ParserClass = importedModule.default || importedModule;
            
            if (!this.ParserClass || typeof this.ParserClass.init !== 'function') {
                 console.warn("Tree-sitter Parser class not found or invalid.");
                 return;
            }
            
            await this.ParserClass.init({
                locateFile(scriptName: string, scriptDirectory: string) {
                    return `https://unpkg.com/web-tree-sitter@0.20.8/${scriptName}`;
                },
            });
            this.parser = new this.ParserClass();
            this.isInitialized = true;
            console.log("Tree-sitter initialized");
        } catch (e) {
            console.error("Failed to initialize Tree-sitter:", e);
        }
    }

    // Helper to fetch WASM with fallback
    private async fetchWasm(filename: string): Promise<Uint8Array | null> {
        for (const baseUrl of BASE_LANG_URLS) {
            const url = `${baseUrl}/${filename}`;
            try {
                const response = await fetch(url);
                if (response.ok) {
                    return new Uint8Array(await response.arrayBuffer());
                } else {
                    console.warn(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
                }
            } catch (e) {
                console.warn(`Network error fetching ${url}:`, e);
            }
        }
        return null;
    }

    async loadLanguage(langKey: string): Promise<boolean> {
        if (!this.isInitialized || !this.parser) await this.init();
        if (!this.isInitialized || !this.ParserClass) return false;
        
        if (this.languages[langKey]) return true;

        const wasmFile = LANGUAGE_MAP[langKey];
        if (!wasmFile) return false;

        try {
            const wasmBytes = await this.fetchWasm(wasmFile);
            if (!wasmBytes) {
                console.error(`Could not load grammar for ${langKey} from any source.`);
                return false;
            }
            
            const lang = await this.ParserClass.Language.load(wasmBytes);
            this.languages[langKey] = lang;
            return true;
        } catch (e) {
            console.warn(`Failed to load grammar for ${langKey}:`, e);
            return false;
        }
    }

    async parseFile(filePath: string, content: string): Promise<CodeSymbol[]> {
        if (!this.isInitialized || !this.parser) await this.init();
        if (!this.isInitialized) return [];

        const ext = filePath.split('.').pop()?.toLowerCase() || '';
        const langKey = EXT_MAP[ext];
        
        if (!langKey || !await this.loadLanguage(langKey)) {
            return []; // Language not supported or failed to load
        }

        this.parser!.setLanguage(this.languages[langKey]);
        
        try {
            const tree = this.parser!.parse(content);
            const symbols = this.extractSymbols(langKey, tree.rootNode, filePath);
            tree.delete(); // Free WASM memory
            return symbols;
        } catch (e) {
            console.error(`Error parsing ${filePath}:`, e);
            return [];
        }
    }

    private extractSymbols(lang: string, root: SyntaxNode, filePath: string): CodeSymbol[] {
        const symbols: CodeSymbol[] = [];
        const imports: string[] = [];

        // Simple complexity scoring based on branching logic
        const calculateComplexity = (node: SyntaxNode): number => {
            let complexity = 1;
            const branchingTypes = ['if_statement', 'for_statement', 'while_statement', 'case_clause', 'catch_clause', 'binary_expression', 'elif_clause'];
            
            const traverseComplexity = (n: SyntaxNode) => {
                if (branchingTypes.includes(n.type)) {
                    if (n.type === 'binary_expression') {
                        if (n.text.includes('&&') || n.text.includes('||') || n.text.includes(' and ') || n.text.includes(' or ')) complexity++;
                    } else {
                        complexity++;
                    }
                }
                for (let i = 0; i < n.childCount; i++) traverseComplexity(n.child(i)!);
            };
            traverseComplexity(node);
            return complexity;
        };

        // Extract comment preceeding a node
        const extractDocString = (node: SyntaxNode): string => {
            let doc = '';
            let prev = node.previousSibling;
            // Iterate backwards through potential comment nodes
            while (prev && (prev.type === 'comment' || prev.type === 'comment_block' || prev.type.includes('comment'))) {
                // Prepend since we are going backwards
                doc = prev.text.replace(/^\/\//, '').replace(/^\/\*/, '').replace(/\*\/$/, '').replace(/^#/, '').trim() + '\n' + doc;
                prev = prev.previousSibling;
            }
            return doc.trim();
        };

        const traverse = (node: SyntaxNode) => {
            const type = node.type;
            
            // Capture Imports - Language Specific Heuristics
            if (type === 'import_declaration' || type === 'import_statement' || type === 'import_from_statement') {
                const text = node.text;
                if (lang === 'python') {
                    // Python: "import os" or "from . import utils"
                    const match = text.match(/(?:from|import)\s+([\w\.]+)/);
                    if (match) imports.push(match[1]);
                } else if (lang === 'c' || lang === 'cpp') {
                    // C/C++: "#include <stdio.h>"
                    const match = text.match(/#include\s+[<"](.*?)[>"]/);
                    if (match) imports.push(match[1]);
                } else {
                    // JS/TS/Go: look for quotes string
                    const match = text.match(/['"](.*?)['"]/);
                    if (match) imports.push(match[1]);
                }
            }

            let symbolType = '';
            let nameNode: SyntaxNode | null = null;
            let signature = '';

            if (type === 'class_definition' || type === 'class_declaration') {
                symbolType = 'class';
                nameNode = node.childForFieldName('name');
            } else if (type === 'function_definition' || type === 'function_declaration' || type === 'method_definition' || type === 'func_def') {
                symbolType = 'function';
                nameNode = node.childForFieldName('name');
                const params = node.childForFieldName('parameters');
                if (params) signature = params.text;
            } else if (type === 'interface_declaration') {
                symbolType = 'interface';
                nameNode = node.childForFieldName('name');
            } else if (type === 'struct_item' || type === 'struct_specifier' || type === 'type_declaration') {
                symbolType = 'struct';
                 nameNode = node.childForFieldName('name') || node.childForFieldName('type_name');
            }

            if (symbolType && nameNode) {
                let details = `${symbolType}`;
                if (signature) details += ` ${signature}`;
                
                const complexity = calculateComplexity(node);
                const docString = extractDocString(node);

                symbols.push({
                    name: nameNode.text,
                    type: symbolType,
                    details: details,
                    file: filePath,
                    startLine: node.startPosition.row + 1,
                    endLine: node.endPosition.row + 1,
                    complexity: complexity,
                    docString: docString,
                    dependencies: [] // Will assign aggregated imports later
                });
            }

            for (let i = 0; i < node.childCount; i++) {
                traverse(node.child(i)!);
            }
        };

        traverse(root);
        
        // Attach file-level dependencies to symbols
        // In a real graph, we'd only attach relevant imports, but file-level is a good approximation
        symbols.forEach(s => s.dependencies = imports);
        
        return symbols;
    }
}

export const treeSitterService = new TreeSitterService();
