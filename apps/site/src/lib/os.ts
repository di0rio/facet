// Shared by the server (release lookup) and the client (download card).
export type Os = "linux" | "windows" | "mac";
export type Asset = { name: string; url: string; size: number; os: Os; kind: string };
export type Release = { version: string; url: string; assets: Asset[] };

export const OS_NAMES: Record<Os, string> = { linux: "Linux", windows: "Windows", mac: "macOS" };
export const OS_ORDER: Os[] = ["linux", "windows", "mac"];
