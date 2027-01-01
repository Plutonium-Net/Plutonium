import origins from './party-origin.cjs'
import requests from './party-request.cjs'
const {httpsOrigin}=origins
const {sameSite,cache}=requests
const root='/party-games'
const feeds=cache()
export async function parties(request,env,{playerId,csrf,assets=env.ASSETS,send=fetch}={}){
  const url=new URL(request.url)
  const local=url.pathname.slice(root.length)
  const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store'}})
  if(!url.pathname.startsWith(root+'/')&&url.pathname!==root)return null
  const site=httpsOrigin(url.origin)
  const document=['','/'].includes(local)&&request.headers.get('sec-fetch-dest')==='document'
  if(url.protocol!=='https:'||url.username||url.password||!sameSite(site,request.headers.get('origin'),request.headers.get('sec-fetch-site'),request.method==='POST',document))return json({error:'Open the game on this HTTPS site.'},403)
  if(!playerId||typeof csrf!=='string'||csrf.length<16)return json({error:'Sign in first.'},401)
  if(request.method==='GET'&&['','/','/widget.js','/party-games.css'].includes(local)){
    const file=local.length<2?'/party-games.html':local
    return assets.fetch(new Request(new URL(root+file,url)))
  }
  const endpoint=env.CHIRP_PARTY_ORIGIN||'https://chirp0.com'
  if(!endpoint||httpsOrigin(endpoint)!==endpoint||!/^cpg_[\w-]{43}$/.test(env.CHIRP_PARTY_KEY||''))return json({error:'Party Games is not configured.'},503)
  async function call(name,body){
    const reply=await send(endpoint+'/api/party-partners/v1/'+name,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(7000),headers:{'x-party-site':site,Authorization:'Bearer '+env.CHIRP_PARTY_KEY,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined})
    if(!reply.ok)throw Error('Party API unavailable')
    return reply.json()
  }
  try{
    if(request.method==='GET'&&local==='/directory'){
      let entry=feeds.get(site)
      if(!entry||entry.key!==env.CHIRP_PARTY_KEY||entry.endpoint!==endpoint||Date.now()>=entry.until){
        entry={key:env.CHIRP_PARTY_KEY,endpoint,until:Date.now()+5000,body:await call('directory')}
        feeds.set(site,entry)
      }
      return json({...entry.body,site,csrf,mine:null,local:false})
    }
    if(request.method==='POST'&&local==='/launch'){
      if(request.headers.get('x-csrf-token')!==csrf||request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return json({error:'Refresh before playing.'},403)
      const {game,id}=await request.json()
      if(typeof id!=='string'&&typeof game!=='string')return json({error:'Choose a party.'},422)
      return json(await call('launch',id?{id}:{game}))
    }
    return json({error:'Unknown party request.'},404)
  }catch{return json({error:'The party is unavailable. Refresh and try again.'},503)}
}
