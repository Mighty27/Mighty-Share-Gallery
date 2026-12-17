import type { Response } from 'express';

export interface FileProgressEvent {
  jobId: string;
  fileIndex: number;
  totalFiles: number;
  filename: string;
  stage: 'converting' | 'metadata' | 'uploading_telegram' | 'done' | 'error';
  percent: number;
  message: string;
  result?: {
    id: string;
    title: string;
    originalFormat: string;
    wasRaw: boolean;
    fileSize: number;
    width: number | null;
    height: number | null;
    storageProvider: string;
    metadataPreserved: boolean;
  };
}

interface JobChannel {
  clients: Set<Response>;
  history: FileProgressEvent[];
  completed: boolean;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

const channels = new Map<string, JobChannel>();

function getOrCreateChannel(jobId: string): JobChannel {
  let ch = channels.get(jobId);
  if (!ch) {
    ch = { clients: new Set(), history: [], completed: false };
    channels.set(jobId, ch);
  }
  return ch;
}

export function subscribeProgress(jobId: string, res: Response): () => void {
  const ch = getOrCreateChannel(jobId);
  ch.clients.add(res);

  for (const event of ch.history) {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  return () => {
    ch.clients.delete(res);
  };
}

export function emitProgress(event: FileProgressEvent): void {
  const ch = getOrCreateChannel(event.jobId);
  ch.history.push(event);
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of ch.clients) {
    client.write(payload);
  }
}

export function completeProgressJob(jobId: string, summary: { uploadedCount: number; failedCount: number }): void {
  const ch = getOrCreateChannel(jobId);
  ch.completed = true;
  const payload = `event: complete\ndata: ${JSON.stringify(summary)}\n\n`;
  for (const client of ch.clients) {
    client.write(payload);
    client.end();
  }
  ch.clients.clear();

  if (ch.cleanupTimer) clearTimeout(ch.cleanupTimer);
  ch.cleanupTimer = setTimeout(() => {
    channels.delete(jobId);
  }, 5 * 60 * 1000);
}
