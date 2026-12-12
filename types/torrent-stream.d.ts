declare module "torrent-stream" {
  import type { EventEmitter } from "node:events";
  import type { Readable } from "node:stream";

  export interface TorrentFile {
    name: string;
    path: string;
    length: number;
    offset: number;
    downloaded?: number;
    createReadStream(options?: { start?: number; end?: number }): Readable;
    select(): void;
    deselect(): void;
  }

  export interface TorrentEngine extends EventEmitter {
    files: TorrentFile[];
    infoHash: string;
    destroy(callback?: () => void): void;
    listen(port?: number): void;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }

  export interface TorrentEngineOptions {
    connections?: number;
    path?: string;
    dht?: boolean;
    tracker?: boolean;
    verify?: boolean;
    uploads?: number;
    tmp?: string;
  }

  export default function torrentStream(
    magnet: string,
    options?: TorrentEngineOptions,
  ): TorrentEngine;
}
