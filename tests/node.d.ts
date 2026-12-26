/** The two Node functions the tests use to read map files. The game itself has no Node types. */
declare module 'node:fs' {
  export function readFileSync(path: URL): Uint8Array;
}
declare module 'node:zlib' {
  export function gunzipSync(data: Uint8Array): Uint8Array;
}
