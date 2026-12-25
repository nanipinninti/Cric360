import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import type { Pool } from 'pg'

// The database always keeps the owner, the permission and the image's ID. The
// bytes are beside them, or in a private bucket under a name made from that ID.
// No bucket address is stored or shown, so the permission is checked each time.
export type Store = {
  put: (id: string, bytes: Buffer) => Promise<unknown>
  get: (id: string) => Promise<Buffer>
  remove: (id: string) => Promise<unknown>
}
// What a handler returns for an image. Bytes are null when the bucket has them.
export class Picture {
  constructor(
    readonly id: string,
    readonly bytes: Buffer | null,
  ) {}
}

// Works with Amazon S3 and with services that copy its interface, such as
// Cloudflare R2, which need an endpoint. The SDK finds the credentials itself.
export function bucketStore(): Store | null {
  const Bucket = process.env.CRIC_S3_BUCKET
  if (!Bucket) return null
  const endpoint = process.env.CRIC_S3_ENDPOINT || undefined
  const client = new S3Client({
    region: process.env.CRIC_S3_REGION || 'auto',
    endpoint,
    forcePathStyle: !!endpoint,
    maxAttempts: 2,
    // Other services reject the newer optional checksums.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  })
  const at = (id: string) => ({ Bucket, Key: `images/${id}.webp` })
  const limit = () => ({ abortSignal: AbortSignal.timeout(10_000) })
  return {
    put: (id, bytes) =>
      client.send(new PutObjectCommand({ ...at(id), Body: bytes, ContentType: 'image/webp' }), limit()),
    get: async (id) => {
      const { Body } = await client.send(new GetObjectCommand(at(id)), limit())
      return Buffer.from(await Body!.transformToByteArray())
    },
    remove: (id) => client.send(new DeleteObjectCommand(at(id)), limit()),
  }
}

// The database notes every image that lost its owner. Deleting it afterwards
// means a bucket that is briefly unavailable never leaves one behind.
export async function sweep(pool: Pool, store: Store) {
  const { rows } = await pool.query<{ id: string }>('SELECT id FROM image_trash LIMIT 200')
  for (const { id } of rows) {
    await store.remove(id)
    await pool.query('DELETE FROM image_trash WHERE id=$1', [id])
  }
  return rows.length
}

const places = [
  ['profiles', 'photo_id', 'photo'],
  ['guests', 'photo_id', 'photo'],
  ['logos', 'id', 'image'],
] as const
// Moves images saved before the bucket was set up. Safe to stop and repeat:
// each one leaves the database only after the bucket has accepted it.
export async function moveImages(pool: Pool, store: Store) {
  let moved = 0
  for (const [table, id, bytes] of places)
    for (;;) {
      const row = (
        await pool.query(`SELECT ${id} AS id,${bytes} AS bytes FROM ${table} WHERE ${bytes} IS NOT NULL LIMIT 1`)
      ).rows[0]
      if (!row) break
      await store.put(row.id, row.bytes)
      const kept = await pool.query(`UPDATE ${table} SET ${bytes}=NULL WHERE ${id}=$1 AND ${bytes} IS NOT NULL`, [row.id])
      if (kept.rowCount) moved++
      // Replaced while it was being copied.
      else await store.remove(row.id)
    }
  return moved
}

const reason = (error: unknown) => (error as { name?: string })?.name ?? 'Error'
export function startImages(pool: Pool, store: Store | null) {
  if (!store) return () => {}
  // Say at once whether the settings work, without printing any of them.
  const probe = 'startup-check'
  store
    .put(probe, Buffer.from('ok'))
    .then(() => store.get(probe))
    .then(() => store.remove(probe))
    .then(() => console.log('Images are saved in the configured bucket.'))
    .catch((e) => console.error(`The image bucket is not working (${reason(e)}). Check the CRIC_S3 settings and its access.`))
  let busy = false
  const timer = setInterval(() => {
    if (busy) return
    busy = true
    sweep(pool, store)
      .catch((e) => console.error(`Old images are still waiting to be deleted (${reason(e)}).`))
      .finally(() => {
        busy = false
      })
  }, 60_000)
  return () => clearInterval(timer)
}
