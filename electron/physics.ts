import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import path from 'node:path';

/** One private child process. JSON-lines RPC over stdio, no network listener. */
export class PhysicsBridge {
  private child?: ChildProcessWithoutNullStreams;
  private sequence = 0;
  private pending = new Map<
    number,
    { resolve: (v: any) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
  >();
  private stderr = '';
  readonly python: string;
  private bundled: boolean;
  constructor(
    private root: string,
    private backend: string,
    resources?: string,
  ) {
    const local = path.join(
      root,
      '.venv',
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
    );
    const worker = resources
      ? path.join(
          resources,
          'physics',
          process.platform === 'win32' ? 'comet-physics.exe' : 'comet-physics',
        )
      : '';
    this.bundled = !process.env.COMET_PYTHON && !!worker && existsSync(worker);
    this.python = this.bundled
      ? worker
      : process.env.COMET_PYTHON || (existsSync(local) ? local : 'python');
  }
  private start() {
    if (this.child) return;
    this.stderr = '';
    const child = spawn(
      this.python,
      this.bundled ? [] : ['-u', path.join(this.backend, 'server.py')],
      { cwd: this.root, windowsHide: true, stdio: 'pipe' },
    );
    this.child = child;
    child.stdin.on('error', () => {
      /* exit handler rejects in-flight requests */
    });
    child.stderr.on('data', (data) => {
      this.stderr = (this.stderr + data.toString()).slice(-4000);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const response = JSON.parse(line);
        const request = this.pending.get(response.id);
        if (!request) return;
        clearTimeout(request.timer);
        this.pending.delete(response.id);
        if (response.error) request.reject(new Error(response.error));
        else request.resolve(response.result);
      } catch {
        /* diagnostics must not be written to stdout */
      }
    });
    const fail = (message: string) => {
      if (this.child === child) this.child = undefined;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(message));
      }
      this.pending.clear();
    };
    child.on('error', (e) =>
      fail(
        `Cannot start Python (${this.python}): ${e.message}. Run the backend setup in README.md.`,
      ),
    );
    child.on('exit', (code) =>
      fail(
        `Physics backend exited (${code}). ${this.stderr || 'Install backend/requirements.txt into .venv.'}`,
      ),
    );
  }
  request(method: string, params: unknown = {}): Promise<any> {
    this.start();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            'Physics backend timed out. Restart the application and check the Python installation.',
          ),
        );
        this.dispose();
      }, 30000);
      this.pending.set(id, { resolve, reject, timer });
      this.child!.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }
  dispose() {
    this.child?.kill();
    this.child = undefined;
  }
}
