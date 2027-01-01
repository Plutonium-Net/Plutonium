'use strict'
const crypto = require('node:crypto')
const fs = require('node:fs')
const {pipeline} = require('node:stream/promises')
const {Transform} = require('node:stream')
const pattern=/^[a-z0-9][a-z0-9_-]{0,119}$/i
const route='/api/party-partners/v1/games'
function localPath(value) {
  if (typeof value!=='string' || !/^\/[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/.test(value) || value.includes('..') || value.includes('//')) throw Error('A local game needs a same-site path')
  return value
}
function create(options={}) {
  const origin=options.origin || process.env.CHIRP_PARTY_ORIGIN || 'https://chirp0.com'
  const key=options.key || process.env.CHIRP_PARTY_KEY
  const mode=options.mode || 'hosted'
  const paths=Object.freeze({...options.localPaths})
  const request=options.fetch || globalThis.fetch
  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/.test(origin) || !/^cpg_[\w-]{43}$/.test(key||'') || !['hosted','local'].includes(mode)) throw Error('Check the Chirp HTTPS origin, party API key and mode')
  if (mode==='local') for(const value of Object.values(paths))localPath(value)
  let cache=null,until=0,working=null
  async function get(endpoint,timeout) {
    const res=await request(origin+route+endpoint,{headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(timeout)})
    if (!res.ok) {cache=null;until=0;throw Error('Chirp Party Games returned HTTP '+res.status)}
    return res
  }
  async function load() {
    const response=await get('',10000)
    const page=await response.json()
    if (!Array.isArray(page.games)||page.games.length>500)throw Error('Invalid catalog')
    const games=page.games.map(g=>{
      if (typeof g.id!=='string' || !pattern.test(g.id) || typeof g.title!=='string' || !Number.isInteger(g.capacity) || g.capacity<2 ||
          g.playUrl!==origin+'/games/parties/'+g.id)throw Error('Invalid game')
      return {id:g.id,title:g.title,capacity:g.capacity,playUrl:g.playUrl,package:g.package}
    })
    cache=games;until=Date.now()+60000
    return games
  }
  async function rows(fresh=false) {
    if (!fresh && cache && Date.now()<until) return cache
    if (!working)working=load().finally(()=>working=null)
    return working
  }
  async function catalog(fresh=false) {
    return (await rows(fresh)).flatMap(g=>{
      if (mode==='local' && !Object.hasOwn(paths,g.id))return []
      return [{id:g.id,title:g.title,capacity:g.capacity,playUrl:mode==='local'?paths[g.id]:g.playUrl}]
    })
  }
  async function download(id,filename) {
    if (!pattern.test(id))throw Error('Invalid game ID')
    const game=(await rows(true)).find(g=>g.id===id)
    const pack=game?.package
    if (!/^[0-9a-f]{64}$/.test(pack?.sha256||'') || !Number.isSafeInteger(pack.bytes) || pack.bytes<1 || pack.bytes>1073741824) throw Error('No authorized package for this game')
    const handle=await fs.promises.open(filename,'wx',0o600)
    let ok=false
    try {
      const res=await get('/'+id+'/package',180000)
      const hash=crypto.createHash('sha256')
      let size=0
      const verify=new Transform({transform(chunk,_,next){
        size+=chunk.length
        if(size>pack.bytes)return next(Error('File larger than expected'))
        hash.update(chunk);next(null,chunk)
      }})
      await pipeline(res.body,verify,handle.createWriteStream())
      if (size!==pack.bytes || hash.digest('hex')!==pack.sha256)throw Error('Package check failed')
      ok=true
      return filename
    } finally {
      await handle.close()
      if(!ok)await fs.promises.unlink(filename).catch(()=>{})
    }
  }
  return {catalog,download}
}
module.exports={create,localPath}
if(require.main===module) {
  Promise.resolve().then(async()=>{
    const service=create()
    const [command,id,file]=process.argv.slice(2)
    if (command==='list')return console.table(await service.catalog())
    if (command==='download' && id && file) return console.log('Verified',await service.download(id,file))
    throw Error('Use list or download GAME_ID DESTINATION.zip')
  }).catch(e=>{console.error(e.message);process.exitCode=1})
}
