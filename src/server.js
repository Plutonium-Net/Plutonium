import http from 'node:http'
import { pathToFileURL } from 'node:url'
import { config } from './config.js'
import { handleRequest } from './routes.js'

export function createServer() {
  return http.createServer((req, res) => {
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-methods', 'GET, HEAD, POST, OPTIONS')
    res.setHeader('access-control-allow-headers', 'content-type, authorization')
    res.setHeader('access-control-expose-headers', 'content-length, content-range')
    res.setHeader('x-content-type-options', 'nosniff')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    handleRequest(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy()
        return
      }
      const status = Number.isInteger(error?.status) ? Math.min(599, Math.max(400, error.status)) : 500
      if (status >= 500) console.error('[bapi]', error)
      const body = { error: status >= 500 && !error?.status ? 'Internal error' : error?.message || 'Internal error' }
      if (error?.detail) body.detail = error.detail
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(body))
    })
  })
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href

if (isEntry) {
  const server = createServer()
  server.listen(config.port, config.host, () => {
    console.log(`BAPI listening on http://${config.host}:${config.port}`)
  })
  server.on('error', (error) => {
    console.error('[bapi] server error', error)
    process.exit(1)
  })
  const stop = () => {
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
