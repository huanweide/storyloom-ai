// STORYLOOM-ADAPT: minimal stand-ins for harness/contracts.ts types that
// vendored context-compiler.ts references (WorkManifest / WorkProfile are only
// used as opaque handles in ContextLoadRequest). When W8 vendors the full
// harness contracts, replace this file's imports with the real contract module.
export interface WorkManifest {
  readonly id: string;
  readonly profileId?: string;
  readonly [key: string]: unknown;
}

export interface WorkProfile {
  readonly id: string;
  readonly title?: string;
  readonly [key: string]: unknown;
}
