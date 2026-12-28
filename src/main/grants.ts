/** Which paths the renderer may touch. A path gets in only through the person or the operating system. */
import { isAbsolute, normalize } from 'node:path'

const key = (path: string) => (process.platform === 'win32' ? normalize(path).toLowerCase() : normalize(path))

export class Grants {
  private readonly paths = new Set<string>()
  add(path: string): void { if (isAbsolute(path) && !path.includes('\0')) this.paths.add(key(path)) }
  has(path: string): boolean { return isAbsolute(path) && !path.includes('\0') && this.paths.has(key(path)) }
}
