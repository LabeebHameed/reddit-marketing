import type { JobDefinition } from "./types";

/**
 * Job registry. Each phase adds its job modules here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const jobs: JobDefinition<any>[] = [];
