import { Pool } from 'pg'
import { bucketStore, moveImages } from './images.js'

const store = bucketStore()
if (!store) {
  console.error('Set CRIC_S3_BUCKET first. Nothing was moved.')
  process.exit(1)
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL })
try {
  console.log(`Moved ${await moveImages(pool, store)} images to the bucket.`)
} catch (error) {
  console.error(`Stopped (${(error as Error).name}). Images not moved yet are still in the database. Run this again.`)
  process.exitCode = 1
} finally {
  await pool.end()
}
