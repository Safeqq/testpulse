export declare const SMOKE_TOKEN: string;

export declare function startMockApi(): Promise<{ url: string; requests: string[]; close(): Promise<void> }>;
