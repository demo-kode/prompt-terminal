// Electron is supplied by Obsidian and external to the plugin bundle.
declare module "electron" {
  export const webUtils: { getPathForFile(file: File): string } | undefined;
}
