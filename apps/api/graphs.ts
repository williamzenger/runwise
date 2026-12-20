import { Worker } from "node:worker_threads";

const unavailable = () => Object.assign(Error("Road service unavailable"), { statusCode: 503 });
export class Graphs {
  private worker?: Worker;
  private cache = new Map<string, Buffer>();
  private queue = new Map<
    string,
    {
      lat: number;
      lon: number;
      promise: Promise<Buffer>;
      resolve: (data: Buffer) => void;
      reject: (error: Error) => void;
    }
  >();
  private timeout?: ReturnType<typeof setTimeout>;
  get(lat: number, lon: number): Promise<Buffer> {
    const key = lat + "," + lon;
    const cached = this.cache.get(key);
    if (cached) return Promise.resolve(cached);
    const current = this.queue.get(key);
    if (current) return current.promise;
    if (this.queue.size >= 3) return Promise.reject(unavailable());
    let resolve!: (value: Buffer) => void, reject!: (err: Error) => void;
    const promise = new Promise<Buffer>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    this.queue.set(key, { promise, resolve, reject, lat, lon });
    if (this.queue.size === 1) this.next();
    return promise;
  }
  private next() {
    const first = this.queue.entries().next().value;
    if (!first) return;
    const [key, job] = first;
    if (!this.worker) {
      const worker = new Worker(new URL("../../scripts/network-worker.mjs", import.meta.url));
      this.worker = worker;
      worker.on("error", () => {
        if (this.worker === worker) this.close();
      });
      worker.on("exit", () => {
        if (this.worker === worker) this.close();
      });
    }
    this.timeout = setTimeout(() => this.close(), 40000);
    this.worker.once("message", (body: Uint8Array | null) => {
      clearTimeout(this.timeout);
      if (!this.queue.delete(key)) return;
      if (body) {
        const data = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
        if (this.cache.size >= 2) this.cache.clear();
        this.cache.set(key, data);
        job.resolve(data);
      } else job.reject(unavailable());
      this.next();
    });
    this.worker.postMessage({ lat: job.lat, lon: job.lon });
  }
  close() {
    clearTimeout(this.timeout);
    const worker = this.worker;
    this.worker = undefined;
    worker?.removeAllListeners("message");
    void worker?.terminate();
    for (const job of this.queue.values()) job.reject(unavailable());
    this.queue.clear();
  }
}
