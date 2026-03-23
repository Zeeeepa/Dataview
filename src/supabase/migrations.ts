
export interface MigrationManifest {
    migrations: string[];
}

export interface MigrationData {
    manifest: MigrationManifest;
    sqlParts: Record<string, string>;
    error?: string;
}

// 000_init.txt now contains the Combined Script with all necessary ALTER statements.
const MIGRATION_FILES: string[] = [
    "000_init.txt",
];


export const loadAllMigrations = async (): Promise<MigrationData> => {
    const sqlParts: Record<string, string> = {};
    const manifest: MigrationManifest = { migrations: MIGRATION_FILES };

    try {
        const fetchPromises = manifest.migrations.map(async (fileName) => {
            try {
                const response = await fetch(`/supabase/migrations/${fileName}`);
                if (!response.ok) {
                    throw new Error(`Failed to fetch ${fileName} (status: ${response.status})`);
                }
                const sql = await response.text();
                sqlParts[fileName] = sql;
            } catch (fileError) {
                console.error(`Error loading migration file ${fileName}:`, fileError);
                sqlParts[fileName] = `-- ERROR: Could not load file ${fileName}.`;
            }
        });

        await Promise.all(fetchPromises);

        return { manifest, sqlParts };

    } catch (error) {
        console.error("Failed to load migrations:", error);
        const errorMessage = error instanceof Error ? error.message : "An unknown error occurred while loading migrations.";
        return {
            manifest: { migrations: [] },
            sqlParts: {},
            error: errorMessage,
        };
    }
};
