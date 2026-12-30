import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { put } from '@vercel/blob';
import { env } from './env.js';
import { HttpError } from './http.js';

const useBlob = () => !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

/** Vercel Blob when a store is connected, otherwise local disk (Docker and development). */
export async function saveImage(name: string, data: Buffer): Promise<string> {
  if (useBlob()) {
    const blob = await put(name, data, { access: 'public', addRandomSuffix: false, contentType: 'image/webp' });
    return blob.url;
  }
  if (process.env.VERCEL) throw new HttpError(503, 'NO_STORAGE', 'Connect a public Blob store in Vercel, then redeploy');
  await mkdir(env.uploadDir, { recursive: true });
  await writeFile(path.join(env.uploadDir, name), data);
  return `/uploads/${name}`;
}
