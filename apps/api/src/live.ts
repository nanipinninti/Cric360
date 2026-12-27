import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { createClient } from 'redis'
import { WebSocketServer, type WebSocket } from 'ws'

// Tells open auction rooms that something changed. The message holds no auction
// data. Each browser then reads the room through the normal request, which
// checks what that person may see, so a socket never has to.
export type Bus = {
  kind: 'redis' | 'local'
  publish: (room: string) => Promise<unknown>
  // Resolves once changes are being heard. The result stops listening. Lost is
  // called if they can no longer be heard, and the room must subscribe again.
  subscribe: (room: string, hear: () => void, lost: () => void) => Promise<() => unknown>
  healthy: () => Promise<unknown>
  close: () => unknown
}

// Enough while one server does everything, as on one computer.
export function memoryBus(): Bus {
  const rooms = new Map<string, Set<() => void>>()
  return {
    kind: 'local',
    publish: async (room) => rooms.get(room)?.forEach((hear) => hear()),
    subscribe: async (room, hear) => {
      const listeners = rooms.get(room) ?? new Set()
      rooms.set(room, listeners.add(hear))
      return () => {
        listeners.delete(hear)
        if (!listeners.size && rooms.get(room) === listeners) rooms.delete(room)
      }
    },
    healthy: async () => {},
    close: () => {},
  }
}

export function within<T>(work: Promise<T>, ms = 3000): Promise<T> {
  let timer: NodeJS.Timeout
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Timeout')), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}
// People in one room can be connected to different servers. Redis passes the
// news between them.
export function redisBus(url: string): Bus {
  type Client = ReturnType<typeof createClient>
  const channel = (room: string) => 'cric:auction:' + room
  let closed = false
  // Connects on first use, and again after a failure. Subscriptions belong to
  // one connection, so everyone who relied on a dropped one is told.
  const link = () => {
    type Link = { client: Promise<Client>; lost: Set<() => void> }
    let current: Link | undefined
    const drop = (old = current) => {
      if (!old) return
      if (old === current) current = undefined
      old.client.then((client) => client.destroy()).catch(() => {})
      const told = [...old.lost]
      old.lost.clear()
      told.forEach((lost) => lost())
    }
    const connect = () => {
      const client = createClient({ url, socket: { reconnectStrategy: false, connectTimeout: 3000 } })
      const mine: Link = { lost: new Set(), client: client.connect().then(() => client as Client) }
      client.on('error', () => drop(mine))
      client.on('end', () => drop(mine))
      return mine
    }
    const use = async <T>(work: (client: Client, lost: Set<() => void>) => Promise<T>) => {
      if (closed) throw new Error('Closed')
      const mine = (current ??= connect())
      try {
        return await within(mine.client.then((client) => work(client, mine.lost)))
      } catch (error) {
        drop(mine)
        throw error
      }
    }
    return { use, drop }
  }
  const sender = link(),
    listener = link()
  return {
    kind: 'redis',
    publish: (room) => {
      const send = () => sender.use((client) => client.publish(channel(room), '1'))
      // A server that was paused may still hold a connection that has died.
      return send().catch(send)
    },
    subscribe: (room, hear, lost) =>
      listener.use(async (client, everyone) => {
        const heard = () => hear()
        everyone.add(lost)
        await client.subscribe(channel(room), heard)
        return () => {
          everyone.delete(lost)
          return client.isOpen && client.unsubscribe(channel(room), heard).catch(() => {})
        }
      }),
    healthy: () => listener.use((client) => client.ping()),
    close: () => {
      closed = true
      sender.drop()
      listener.drop()
    },
  }
}

type Room = { sockets: Set<WebSocket>; ready: Promise<() => unknown> }
type Options = {
  // Which addresses may be used. Leave out behind a host that checks this.
  hosts?: string[]
  // A hosted server ends every connection after a while. Close earlier, a few
  // at a time, so browsers reconnect without noticing.
  lifetime?: number
  beat?: number
  limit?: number
}
const address = /^\/v1\/auctions\/([0-9a-f-]{36})\/live$/
export function attachLive(server: Server, bus: Bus, { hosts, lifetime, beat = 5000, limit = 1000 }: Options = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256, perMessageDeflate: false })
  const rooms = new Map<string, Room>()
  const silent = new Map<WebSocket, number>()

  // Forget a room that hears nothing at once. Its browsers come back to a new
  // one, however long the old connections take to close.
  function retire(id: string, room: Room) {
    if (rooms.get(id) === room) rooms.delete(id)
    room.sockets.forEach((s) => s.close(1013))
  }
  function open(id: string) {
    const sockets = new Set<WebSocket>()
    const ready = bus.subscribe(
      id,
      () => sockets.forEach((s) => s.send('changed')),
      () => retire(id, room),
    )
    const room: Room = { sockets, ready }
    rooms.set(id, room)
    ready.catch(() => retire(id, room))
    return room
  }
  function join(id: string, socket: WebSocket) {
    const { sockets, ready } = rooms.get(id) ?? open(id)
    sockets.add(socket)
    silent.set(socket, 0)
    // Only now is no change missed, so the browser reads the room after this.
    ready.then(
      () => socket.send('ready'),
      () => socket.close(1013),
    )
    const end = lifetime && setTimeout(() => socket.close(1012), lifetime * (0.85 + Math.random() * 0.15))
    socket.on('pong', () => silent.set(socket, 0))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      if (end) clearTimeout(end)
      silent.delete(socket)
      sockets.delete(socket)
      if (sockets.size) return
      if (rooms.get(id)?.sockets === sockets) rooms.delete(id)
      ready.then((stop) => stop()).catch(() => {})
    })
  }

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.once('finish', () => socket.destroy())
    const refuse = (status: string) =>
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    socket.on('error', () => socket.destroy())
    const id = address.exec((req.url ?? '').split('?')[0])?.[1]
    const host = req.headers.host ?? ''
    if (!id) return refuse('404 Not Found')
    // Browsers always name the page that opened a socket. Only ours may.
    if ((hosts && !hosts.includes(host)) || !/^https?:$/.test(origin(req)?.protocol ?? '') || origin(req)!.host !== host)
      return refuse('403 Forbidden')
    if (silent.size >= limit) return refuse('503 Service Unavailable')
    wss.handleUpgrade(req, socket, head, (ws) => join(id, ws))
  })

  // A beat promises that changes are still being heard, not only that the
  // socket is open. Without it a browser returns to asking by itself.
  let checking = false
  const timer = setInterval(async () => {
    if (checking || !silent.size) return
    checking = true
    try {
      await bus.healthy()
      for (const [socket, missed] of silent) {
        if (missed > 5 || socket.bufferedAmount > 65_536) {
          socket.terminate()
          continue
        }
        silent.set(socket, missed + 1)
        socket.ping()
        socket.send('beat')
      }
    } catch {
      console.error('Live auction updates are interrupted. Open rooms ask for changes instead.')
      for (const [id, room] of [...rooms]) retire(id, room)
    } finally {
      checking = false
    }
  }, beat)
  timer.unref()
  return () => {
    clearInterval(timer)
    for (const socket of silent.keys()) socket.terminate()
    return bus.close()
  }
}
function origin(req: IncomingMessage) {
  try {
    return new URL(req.headers.origin ?? '')
  } catch {
    return null
  }
}
