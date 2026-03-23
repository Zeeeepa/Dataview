
export interface AnalysisIssue {
  severity: 'error' | 'warning' | 'info';
  type: string;
  message: string;
  file: string;
  line?: number;
  column?: number;
}

export interface AnalysisReport {
  timestamp: string;
  filesAnalyzed: number;
  totalEntities: number;
  issues: AnalysisIssue[];
  summary: Record<string, any>;
}

export abstract class AnalysisService {
  protected name: string;

  constructor(name: string) {
    this.name = name;
  }

  protected log(level: 'info' | 'warn' | 'error', message: string): void {
      console.log(`[${this.name}] [${level.toUpperCase()}] ${message}`);
  }

  /**
   * Run the analysis on a list of file objects
   */
  async analyze(files: { path: string; content: string }[]): Promise<AnalysisReport> {
      this.log('info', `Starting analysis on ${files.length} files...`);
      
      const issues: AnalysisIssue[] = [];
      let summary: Record<string, any> = {};

      try {
          summary = await this.performAnalysis(files, issues);
      } catch (error: any) {
          this.log('error', `Analysis failed: ${error.message}`);
          issues.push({
              severity: 'error',
              type: 'ANALYSIS_FAILURE',
              message: `Internal error: ${error.message}`,
              file: 'N/A'
          });
      }

      const report: AnalysisReport = {
        timestamp: new Date().toISOString(),
        filesAnalyzed: files.length,
        totalEntities: summary.totalEntities || 0,
        issues,
        summary
      };

      return report;
  }

  /**
   * Abstract method to be implemented by specific analyzers
   */
  protected abstract performAnalysis(
    files: { path: string; content: string }[],
    issues: AnalysisIssue[]
  ): Promise<Record<string, any>>;
}
