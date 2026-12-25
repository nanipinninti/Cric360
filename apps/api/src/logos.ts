import type { Request, RequestHandler, Response, Router } from 'express'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { Picture } from './images.js'
import type { Handler, PrivateHandler, audit, check } from './app.js'

type Services = {
  route: (fn: Handler) => RequestHandler
  auth: (fn: PrivateHandler) => RequestHandler
  audit: typeof audit
  check: typeof check
  manage: (db: PoolClient, user: { id: string; admin: boolean }, event: string) => Promise<void>
  readPhoto: (req: Request, res: Response) => Promise<Buffer>
}
const uuid = z.string().uuid().toLowerCase()

// A logo is public, unlike a photo of a person. Both columns are SQL
// expressions. Pass 'NULL' as the team for the tournament's own logo.
export const logoUrl = (event: string, team = 'NULL') =>
  `(SELECT '/v1/logos/'||logo.id FROM logos logo WHERE logo.event_id=${event} AND logo.team_id IS NOT DISTINCT FROM ${team})`

export function registerLogos(api: Router, services: Services) {
  const { route, auth, audit, manage, readPhoto } = services
  const check: Services['check'] = services.check

  const change = auth(async ({ db, user, req, res, save }) => {
    const event = uuid.parse(req.params.id)
    const team = req.params.teamId ? uuid.parse(req.params.teamId) : null
    check((await db.query('SELECT 1 FROM tournaments WHERE event_id=$1', [event])).rowCount, 404, 'Tournament not found')
    await manage(db, user, event)
    if (team)
      check(
        (
          await db.query(
            "SELECT 1 FROM tournament_entries WHERE id=$1 AND event_id=$2 AND kind='team' AND status='approved'",
            [team, event],
          )
        ).rowCount,
        404,
        'Approve the team before adding a logo.',
      )
    // Read the upload first. A slow connection must not hold up an auction.
    const image = req.method === 'POST' ? await save(await readPhoto(req, res)) : null
    const old = await db.query('DELETE FROM logos WHERE event_id=$1 AND team_id IS NOT DISTINCT FROM $2::uuid', [event, team])
    // A new address for every version lets browsers keep each one for good.
    if (image)
      await db.query('INSERT INTO logos(id,event_id,team_id,image) VALUES($1,$2,$3,$4)', [image.id, event, team, image.bytes])
    if (image || old.rowCount)
      await audit(db, user, image ? 'Logo saved' : 'Logo removed', team ?? event, { eventId: event })
    return { logoUrl: image ? '/v1/logos/' + image.id : null }
  })
  for (const path of ['/tournaments/:id/logo', '/tournaments/:id/teams/:teamId/logo']) {
    api.post(path, change)
    api.delete(path, change)
  }
  api.get(
    '/logos/:id',
    route(async ({ db, req, res }) => {
      const row = (await db.query('SELECT id,image FROM logos WHERE id=$1', [uuid.parse(req.params.id)])).rows[0]
      check(row, 404, 'Logo not found')
      res.set('Cache-Control', 'public, max-age=31536000, immutable')
      return new Picture(row.id, row.image)
    }),
  )
}
