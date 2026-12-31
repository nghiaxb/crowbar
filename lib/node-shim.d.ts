// Minimal zero-dependency ambient declarations for Node built-ins used across Crowbar's TypeScript modules,
// allowing strict `tsc --noEmit` without shipping `node_modules` or `@types/node`.
declare namespace NodeJS {
  interface ProcessEnv {
    [key: string]: string | undefined;
  }
}

interface Buffer extends Uint8Array {
  equals(other: Uint8Array): boolean;
  toString(encoding?: string, start?: number, end?: number): string;
  subarray(begin?: number, end?: number): Buffer;
  indexOf(value: string | number | Uint8Array, byteOffset?: number, encoding?: string): number;
  readonly length: number;
}

declare const Buffer: {
  from(data: string, encoding?: string): Buffer;
  from(data: ArrayLike<number> | ArrayBufferView): Buffer;
  alloc(size: number, fill?: number | string): Buffer;
  concat(list: ReadonlyArray<Uint8Array>, totalLength?: number): Buffer;
  byteLength(string: string, encoding?: string): number;
};

declare function setTimeout(callback: (...args: unknown[]) => void, ms?: number): unknown;

declare const process: {
  argv: string[];
  env: NodeJS.ProcessEnv;
  platform: string;
  execPath: string;
  pid: number;
  cwd(): string;
  exit(code?: number): never;
  stdin: {
    on(event: "data", listener: (chunk: Buffer) => void): void;
    on(event: "end" | "error" | "close", listener: (err?: Error) => void): void;
    once(event: "end", listener: () => void): void;
    setEncoding(encoding: "utf8"): void;
    resume(): void;
  };
  stdout: {
    write(chunk: string | Uint8Array, done?: () => void): boolean;
  };
  stderr: {
    write(chunk: string | Uint8Array): boolean;
  };
};

declare module "node:fs" {
  export interface Stats {
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
    size: number;
    mtimeMs: number;
  }
  function existsSync(path: string): boolean;
  function statSync(path: string): Stats;
  function lstatSync(path: string): Stats;
  function lstatSync(path: string, options: { throwIfNoEntry: false }): Stats | undefined;
  function copyFileSync(from: string, to: string): void;
  function utimesSync(path: string, atime: Date | number, mtime: Date | number): void;
  function readFileSync(path: string): Buffer;
  function readFileSync(path: string, encoding: "utf8"): string;
  function writeFileSync(path: string, data: string | Uint8Array, options?: "utf8" | { mode?: number }): void;
  function renameSync(from: string, to: string): void;
  function mkdirSync(path: string, options?: { recursive?: boolean; mode?: number }): void;
  function readdirSync(path: string): string[];
  function unlinkSync(path: string): void;
  function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
  function mkdtempSync(prefix: string): string;
  const _default: {
    existsSync: typeof existsSync;
    statSync: typeof statSync;
    lstatSync: typeof lstatSync;
    copyFileSync: typeof copyFileSync;
    utimesSync: typeof utimesSync;
    readFileSync: typeof readFileSync;
    writeFileSync: typeof writeFileSync;
    renameSync: typeof renameSync;
    mkdirSync: typeof mkdirSync;
    readdirSync: typeof readdirSync;
    unlinkSync: typeof unlinkSync;
    rmSync: typeof rmSync;
    mkdtempSync: typeof mkdtempSync;
  };
  export default _default;
}

declare module "node:path" {
  function join(...paths: string[]): string;
  function resolve(...paths: string[]): string;
  function dirname(p: string): string;
  function basename(p: string, ext?: string): string;
  function extname(p: string): string;
  function relative(from: string, to: string): string;
  function isAbsolute(p: string): boolean;
  const sep: string;
  const _default: {
    join: typeof join;
    resolve: typeof resolve;
    dirname: typeof dirname;
    basename: typeof basename;
    extname: typeof extname;
    relative: typeof relative;
    isAbsolute: typeof isAbsolute;
    sep: string;
    posix: { normalize(p: string): string };
  };
  export default _default;
}

declare module "node:os" {
  function homedir(): string;
  function tmpdir(): string;
  const _default: { homedir: typeof homedir; tmpdir: typeof tmpdir };
  export default _default;
}

declare module "node:crypto" {
  interface Hash {
    update(data: string | Uint8Array): Hash;
    digest(encoding: "hex" | "base64" | "base64url"): string;
  }
  function createHash(algorithm: string): Hash;
  const _default: { createHash: typeof createHash };
  export default _default;
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}

declare module "node:child_process" {
  interface ExecSyncOptions {
    cwd?: string;
    encoding?: "utf8" | "buffer";
    maxBuffer?: number;
    timeout?: number;
    env?: NodeJS.ProcessEnv;
    input?: string | Uint8Array;
    stdio?: unknown;
    shell?: boolean | string;
    windowsHide?: boolean;
  }
  interface ChildProcess {
    unref(): void;
    stdin: { write(data: string | Uint8Array): boolean; end(): void };
    stdout: { on(event: "data", cb: (chunk: Buffer) => void): void };
    stderr: { on(event: "data", cb: (chunk: Buffer) => void): void };
    on(event: "exit" | "close" | "error", cb: (...args: unknown[]) => void): void;
    kill(signal?: string): boolean;
  }
  export function execFileSync(file: string, args: ReadonlyArray<string>, options: ExecSyncOptions & { encoding: "utf8" }): string;
  export function execFileSync(file: string, args?: ReadonlyArray<string>, options?: ExecSyncOptions): Buffer | string;
  export function spawn(file: string, args?: ReadonlyArray<string>, options?: Record<string, unknown>): ChildProcess;
}

declare module "node:test" {
  type TestFn = (name: string, fn: () => void | Promise<void>) => Promise<void>;
  const test: TestFn;
  export default test;
}

declare module "node:assert/strict" {
  const assert: {
    ok(value: unknown, message?: string): asserts value;
    equal<T>(actual: T, expected: T, message?: string): void;
    notEqual<T>(actual: T, expected: T, message?: string): void;
    deepEqual<T>(actual: T, expected: T, message?: string): void;
    match(string: string, regexp: RegExp, message?: string): void;
    doesNotMatch(string: string, regexp: RegExp, message?: string): void;
    throws(block: () => unknown, error?: RegExp | ((err: unknown) => boolean), message?: string): void;
  };
  export default assert;
}
