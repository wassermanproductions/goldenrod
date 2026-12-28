/**
 * Which paths one window may touch. A path gets in only through the person or the operating system,
 * and every window has its own list, so a script open in one window is out of reach of the others.
 */
import { posix, win32 } from 'node:path'

/** One spelling for a path. Windows does not tell capitals apart and takes either slash. */
export function pathKey(path: string, platform: NodeJS.Platform = process.platform): string {
  return platform === 'win32' ? win32.normalize(path).toLowerCase() : posix.normalize(path)
}

export class Grants {
  private readonly paths = new Set<string>()
  constructor(private readonly platform: NodeJS.Platform = process.platform) {}
  private valid(path: string): boolean { return (this.platform === 'win32' ? win32 : posix).isAbsolute(path) && !path.includes('\0') }
  add(path: string): void { if (this.valid(path)) this.paths.add(pathKey(path, this.platform)) }
  has(path: string): boolean { return this.valid(path) && this.paths.has(pathKey(path, this.platform)) }
  remove(path: string): void { this.paths.delete(pathKey(path, this.platform)) }
}
