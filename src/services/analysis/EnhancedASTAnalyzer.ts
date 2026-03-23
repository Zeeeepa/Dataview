
import * as ts from 'typescript';
import { AnalysisService, AnalysisIssue } from './AnalysisService';

interface EntityInfo {
  name: string;
  type: 'class' | 'interface' | 'type' | 'enum' | 'function' | 'const' | 'service';
  file: string;
  line: number;
  exportType: 'default' | 'named' | 'none';
  complexity?: number;
  dependencies: string[];
}

interface FeatureDefinition {
    id: string;
    patterns: string[];
    category: 'frontend' | 'backend' | 'database' | 'testing' | 'utility' | 'ai' | 'auth' | 'state';
}

const KNOWN_FEATURES: FeatureDefinition[] = [
    { id: 'React', patterns: ['react', 'react-dom'], category: 'frontend' },
    { id: 'Next.js', patterns: ['next'], category: 'frontend' },
    { id: 'Vue', patterns: ['vue'], category: 'frontend' },
    { id: 'Angular', patterns: ['@angular/core'], category: 'frontend' },
    { id: 'Tailwind CSS', patterns: ['tailwindcss'], category: 'frontend' },
    { id: 'Supabase', patterns: ['@supabase/supabase-js'], category: 'database' },
    { id: 'Firebase', patterns: ['firebase'], category: 'database' },
    { id: 'Redux', patterns: ['redux', '@reduxjs/toolkit'], category: 'state' },
    { id: 'Zustand', patterns: ['zustand'], category: 'state' },
    { id: 'Jest', patterns: ['jest'], category: 'testing' },
    { id: 'Vitest', patterns: ['vitest'], category: 'testing' },
    { id: 'OpenAI', patterns: ['openai'], category: 'ai' },
    { id: 'LangChain', patterns: ['langchain'], category: 'ai' },
    { id: 'Zod', patterns: ['zod'], category: 'utility' }
];

export class EnhancedASTAnalyzer extends AnalysisService {
  private entities: Map<string, EntityInfo> = new Map();
  private externalImports: Set<string> = new Set();

  constructor() {
    super('EnhancedAST');
  }

  protected async performAnalysis(files: { path: string; content: string }[], issues: AnalysisIssue[]): Promise<Record<string, any>> {
    this.entities.clear();
    this.externalImports.clear();

    for (const file of files) {
        try {
            const sourceFile = ts.createSourceFile(
                file.path,
                file.content,
                ts.ScriptTarget.Latest,
                true
            );
            this.analyzeSourceFile(sourceFile, file.path, issues);
        } catch (e: any) {
            console.warn(`Failed to parse ${file.path}:`, e);
        }
    }

    const features = this.detectProjectFeatures();
    const circularDeps = 0; // Simplified for browser version to avoid recursion stack issues on large graphs
    const unusedExports = 0;

    return {
      totalFiles: files.length,
      totalEntities: this.entities.size,
      features,
      codeSmells: issues.filter(i => i.type === 'CODE_SMELL' || i.type === 'COMPLEXITY').length,
      entities: Array.from(this.entities.values())
    };
  }

  private analyzeSourceFile(sourceFile: ts.SourceFile, filePath: string, issues: AnalysisIssue[]) {
    // 1. Scan for imports
    ts.forEachChild(sourceFile, (node) => {
        if (ts.isImportDeclaration(node)) {
            const moduleSpecifier = (node.moduleSpecifier as ts.StringLiteral).text;
            if (!moduleSpecifier.startsWith('.')) {
                this.externalImports.add(moduleSpecifier);
            }
        }
    });

    // 2. Scan content for smells (regex based for speed/simplicity in browser)
    const text = sourceFile.text;
    if (text.includes('console.log')) {
        const pos = text.indexOf('console.log');
        const { line } = sourceFile.getLineAndCharacterOfPosition(pos);
        issues.push({
            severity: 'info',
            type: 'CODE_SMELL',
            message: 'Console logging detected',
            file: filePath,
            line: line + 1
        });
    }
    if (text.includes('any')) {
         // Simple check, a real AST check is better but explicit 'any' usually appears as type
         // We'll skip granular AST 'any' check for performance here to avoid false positives in strings
    }

    // 3. Extract Entities via AST
    const visit = (node: ts.Node) => {
        if (ts.isClassDeclaration(node) && node.name) {
            this.entities.set(`${filePath}:${node.name.text}`, {
                name: node.name.text,
                type: 'class',
                file: filePath,
                line: sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
                exportType: this.getExportType(node),
                dependencies: []
            });
        } else if (ts.isFunctionDeclaration(node) && node.name) {
            const complexity = this.calculateComplexity(node);
            if (complexity > 15) {
                issues.push({
                    severity: 'warning',
                    type: 'COMPLEXITY',
                    message: `Function '${node.name.text}' has high complexity (${complexity})`,
                    file: filePath,
                    line: sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
                });
            }
            this.entities.set(`${filePath}:${node.name.text}`, {
                name: node.name.text,
                type: 'function',
                file: filePath,
                line: sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1,
                exportType: this.getExportType(node),
                complexity,
                dependencies: []
            });
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  private detectProjectFeatures(): string[] {
      const features = new Set<string>();
      const allImports = Array.from(this.externalImports);

      for (const feature of KNOWN_FEATURES) {
          if (feature.patterns.some(pat => allImports.some(imp => imp.includes(pat)))) {
              features.add(feature.id);
          }
      }
      return Array.from(features);
  }

  private getExportType(node: ts.Node): 'default' | 'named' | 'none' {
      // Access modifiers safely as they might not be on the generic Node type in recent TS versions
      const modifiers = (node as any).modifiers;
      if (!modifiers || !Array.isArray(modifiers)) return 'none';
      const hasExport = modifiers.some((m: any) => m.kind === ts.SyntaxKind.ExportKeyword);
      const hasDefault = modifiers.some((m: any) => m.kind === ts.SyntaxKind.DefaultKeyword);
      if (hasDefault) return 'default';
      if (hasExport) return 'named';
      return 'none';
  }

  private calculateComplexity(node: ts.Node): number {
      let complexity = 1;
      const visit = (n: ts.Node) => {
          switch (n.kind) {
              case ts.SyntaxKind.IfStatement:
              case ts.SyntaxKind.ForStatement:
              case ts.SyntaxKind.WhileStatement:
              case ts.SyntaxKind.CaseClause:
              case ts.SyntaxKind.CatchClause:
              case ts.SyntaxKind.ConditionalExpression: // Ternary
                  complexity++;
                  break;
              case ts.SyntaxKind.BinaryExpression:
                  const binaryExpr = n as ts.BinaryExpression;
                  if (binaryExpr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || 
                      binaryExpr.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
                      complexity++;
                  }
                  break;
          }
          ts.forEachChild(n, visit);
      };
      visit(node);
      return complexity;
  }
}