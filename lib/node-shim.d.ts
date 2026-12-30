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
  isBuffer(obj: unknown): obj is Buffer;
};

interface TimerHandle {
  unref(): TimerHandle;
}

declare function setTimeout(callback: (...args: unknown[]) => void, ms?: number): TimerHandle;
declare function clearTimeout(handle: TimerHandle | undefined): void;

declare const process: {
  argv: string[];
  env: NodeJS.ProcessEnv;
  platform: string;
  execPath: string;
  cwd(): string;
  exit(code?: number): never;
  stdin: {
    isTTY?: boolean;
    on(event: "data", listener: (chunk: Buffer) => void): void;
    on(event: "end" | "error" | "close", listener: (err?: Error) => void): void;
    removeAllListeners(): void;
    pause(): void;
    resume(): void;
    unref(): void;
    destroy(): void;
  };
  stdout: {
    write(chunk: string | Uint8Array): boolean;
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
  export interface Dirent {
    name: string;
    isFile(): boolean;
    isDirectory(): boolean;
  }
  function existsSync(path: string): boolean;
  function statSync(path: string): Stats;
  function lstatSync(path: string): Stats;
  function lstatSync(path: string, options: { throwIfNoEntry: false }): Stats | undefined;
  function copyFileSync(from: string, to: string): void;
  function utimesSync(path: string, atime: Date | number, mtime: Date | number): void;
  function readFileSync(path: string): Buffer;
  function readFileSync(path: string, encoding: "utf8"): string;
  function writeFileSync(path: string, data: string | Uint8Array, encoding?: "utf8"): void;
  function appendFileSync(path: string, data: string | Uint8Array, encoding?: "utf8"): void;
  function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  function readdirSync(path: string): string[];
  function readdirSync(path: string, options: { withFileTypes: true }): Dirent[];
  function unlinkSync(path: string): void;
  function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
  function mkdtempSync(prefix: string): string;
  function openSync(path: string, flags: string): number;
  function readSync(fd: number, buffer: Uint8Array, offset: number, length: number, position: number | null): number;
  function closeSync(fd: number): void;
  const _default: {
    existsSync: typeof existsSync;
    statSync: typeof statSync;
    lstatSync: typeof lstatSync;
    copyFileSync: typeof copyFileSync;
    utimesSync: typeof utimesSync;
    readFileSync: typeof readFileSync;
    writeFileSync: typeof writeFileSync;
    appendFileSync: typeof appendFileSync;
    mkdirSync: typeof mkdirSync;
    readdirSync: typeof readdirSync;
    unlinkSync: typeof unlinkSync;
    rmSync: typeof rmSync;
    mkdtempSync: typeof mkdtempSync;
    openSync: typeof openSync;
    readSync: typeof readSync;
    closeSync: typeof closeSync;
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
  export function pathToFileURL(path: string): URL;
}

declare module "node:module" {
  export function createRequire(filename: string | URL): (id: string) => unknown;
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
  }
  interface SpawnResult {
    status: number | null;
    stdout: string;
    stderr: string;
    error?: Error;
  }
  interface ChildProcess {
    stdin: { write(data: string | Uint8Array): boolean; end(): void };
    stdout: { on(event: "data", cb: (chunk: Buffer) => void): void };
    stderr: { on(event: "data", cb: (chunk: Buffer) => void): void };
    on(event: "exit" | "close" | "error", cb: (...args: unknown[]) => void): void;
    kill(signal?: string): boolean;
  }
  export function execFileSync(file: string, args: ReadonlyArray<string>, options: ExecSyncOptions & { encoding: "utf8" }): string;
  export function execFileSync(file: string, args?: ReadonlyArray<string>, options?: ExecSyncOptions): Buffer | string;
  export function execSync(command: string, options: ExecSyncOptions & { encoding: "utf8" }): string;
  export function spawnSync(file: string, args: ReadonlyArray<string>, options: ExecSyncOptions & { encoding: "utf8" }): SpawnResult;
  export function spawnSync(command: string, options: ExecSyncOptions & { encoding: "utf8"; shell: boolean }): SpawnResult;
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
