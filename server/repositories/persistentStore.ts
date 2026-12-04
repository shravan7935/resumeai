import fs from 'fs';
import path from 'path';

/**
 * Restart-safe local JSON store using atomic temp-file + rename writes.
 * In NODE_ENV=test, disk persistence is disabled unless an explicit filePath is provided,
 * preventing cross-worker interference across parallel test files.
 */
export class DurableJsonStore<T> {
  private memory: Map<string, T> = new Map();
  private readonly filePath: string | null;
  private loaded = false;

  constructor(fileName: string, options?: { filePath?: string; disableDisk?: boolean }) {
    const isTest = process.env.NODE_ENV === 'test';
    if (options?.filePath) {
      this.filePath = options.filePath;
    } else if (options?.disableDisk || isTest) {
      this.filePath = null;
    } else {
      const storageDir =
        (process.env.STATE_STORAGE_DIR || '').trim() ||
        path.join(process.cwd(), '.resumeai-state');
      this.filePath = path.join(storageDir, fileName);
    }
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.filePath) return;

    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        if (raw.trim()) {
          const parsed = JSON.parse(raw) as Record<string, T>;
          if (parsed && typeof parsed === 'object') {
            this.memory = new Map(Object.entries(parsed));
          }
        }
      }
    } catch {
      this.memory = new Map();
    }
  }

  private flush(): void {
    if (!this.filePath) return;
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const obj = Object.fromEntries(this.memory.entries());
      const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(obj), 'utf8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Non-fatal in read-only filesystems
    }
  }

  get(key: string): T | undefined {
    this.ensureLoaded();
    return this.memory.get(key);
  }

  has(key: string): boolean {
    this.ensureLoaded();
    return this.memory.has(key);
  }

  set(key: string, value: T): this {
    this.ensureLoaded();
    this.memory.set(key, value);
    this.flush();
    return this;
  }

  delete(key: string): boolean {
    this.ensureLoaded();
    const deleted = this.memory.delete(key);
    if (deleted) {
      this.flush();
    }
    return deleted;
  }

  clear(): void {
    this.loaded = true;
    this.memory.clear();
    this.flush();
  }

  entries(): IterableIterator<[string, T]> {
    this.ensureLoaded();
    return this.memory.entries();
  }

  keys(): IterableIterator<string> {
    this.ensureLoaded();
    return this.memory.keys();
  }

  values(): IterableIterator<T> {
    this.ensureLoaded();
    return this.memory.values();
  }

  get size(): number {
    this.ensureLoaded();
    return this.memory.size;
  }

  reloadFromDisk(): void {
    this.loaded = false;
    this.memory.clear();
    this.ensureLoaded();
  }
}
