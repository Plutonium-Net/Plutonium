import origins from './party-origin.cjs'
import requests from './party-request.cjs'
const {httpsOrigin}=origins
const {sameSite,cache}=requests
import controls from './match-controls.cjs'
const {control,socketPath,launchIssue}=controls
const siteRoot='/party-games'
const api='/api/party-partners/v1'
const encode=s=>btoa(String.fromCharCode(...s)).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'')
const bytes=s=>new TextEncoder().encode(s)
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const assets=/^\/(?:game-assets\/|game-party-ui\/(?:random|polytrack|stage)\.css$|chirpetleague\/web\/|work\/play\/chirpetleague$|api\/solo\/granny28\/)/
const route=/^\/api\/game-parties\/([A-Z2-9]{8})\/(court|events|track-data|track)$/
const play=/^\/party-games\/play\/([A-Z2-9]{8})\/(court)$/
const ticket=/^\/api\/party\/runtime\/([\w-]{43}\.[a-z0-9]+)$/
const feeds=cache()
const LOCAL_DEV=/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/
function hostOf(value){try{return new URL(value).hostname.toLowerCase()}catch{return ''}}
function relatedHost(a,b){
  const x=hostOf(a),y=hostOf(b)
  if(!x||!y)return false
  return x===y||x.endsWith('.'+y)||y.endsWith('.'+x)
}
function allowFraming(policy,appOrigin){
  const app=httpsOrigin(appOrigin||'')
  if(!app)return policy
  const extra=[app]
  const host=new URL(app).hostname
  if(!host.startsWith('[')&&host.split('.').length===2)extra.push('https://*.'+host)
  const parts=String(policy).split(';').map(p=>p.trim()).filter(Boolean)
  let found=false
  const out=parts.map(part=>{
    const items=part.split(/\s+/)
    if(items[0].toLowerCase()!=='frame-ancestors')return part
    found=true
    const values=items.slice(1)
    if(!values.includes("'self'"))values.unshift("'self'")
    for(const value of extra)if(!values.includes(value))values.push(value)
    return 'frame-ancestors '+values.join(' ')
  })
  if(!found)out.push("frame-ancestors 'self' "+extra.join(' '))
  return out.join('; ')
}
function siteAllowed(site,appOrigin,request,required,document){
  const origin=request.headers.get('origin'),context=request.headers.get('sec-fetch-site')
  if(sameSite(site,origin,context,required,document))return true
  if(!site)return false
  if(origin==null)return !required&&context==='same-site'&&relatedHost(site,httpsOrigin(appOrigin||''))
  if(LOCAL_DEV.test(origin))return true
  const okContext=!context||context==='same-origin'||context==='same-site'
  if(!okContext)return false
  const app=httpsOrigin(appOrigin||'')
  if(app&&httpsOrigin(origin)===app)return true
  return relatedHost(site,httpsOrigin(origin))
}
export function handlesParty(path){
  return path===siteRoot||path.startsWith(siteRoot+'/')||path==='/api/chirpetleague/profile'||assets.test(path)||route.test(path)||ticket.test(path)||socketPath.test(path)
}
function sockets(up){
  const pair=new WebSocketPair()
  const peer=pair[1]
  up.binaryType=peer.binaryType='arraybuffer'
  peer.accept()
  up.accept()
  function end(){
    for(const side of [up,peer])try{if(side.readyState===1)side.close(1000,'Match closed')}catch{}
  }
  function bind(source,target,max){
    source.addEventListener('message',e=>{
      const data=e.data
      if((typeof data==='string'?data.length:data.byteLength)>max)return end()
      try{target.send(data)}catch{end()}
    })
    source.addEventListener('close',end)
    source.addEventListener('error',end)
  }
  bind(peer,up,65536)
  bind(up,peer,4194304)
  return new Response(null,{status:101,webSocket:pair[0]})
}
export async function gameServer(request,env,{playerId,csrf,files=env.ASSETS,send=fetch,appOrigin='',base=''}={}){
  const url=new URL(request.url),path=url.pathname,method=request.method
  if(!handlesParty(path))return null
  if(typeof playerId!=='string'||!playerId.trim()||playerId.length>200||typeof csrf!=='string'||csrf.length<16)return json({error:'Sign in first.'},401)
  const key=env.CHIRP_PARTY_KEY,origin=env.CHIRP_PARTY_ORIGIN||'https://chirp0.com'
  if(!origin||httpsOrigin(origin)!==origin||!/^cpg_[\w-]{43}$/.test(key||''))return json({error:'Game server settings are incomplete.'},503)
  if(method!=='GET'&&method!=='POST')return json({error:'Invalid game action.'},405)
  const socket=socketPath.exec(path)
  const site=httpsOrigin(url.origin)
  const document=(path===siteRoot||path===siteRoot+'/')&&request.headers.get('sec-fetch-dest')==='document'
  if(url.protocol!=='https:'||url.username||url.password||!siteAllowed(site,appOrigin,request,!!socket||method==='POST',document))return json({error:'Open the game on this site.'},403)
  if(method==='POST'&&(request.headers.get('x-csrf-token')!==csrf||request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'))return json({error:'Refresh before playing.'},403)
  const root=origin+api
  const access={authorization:'Bearer '+key,'x-party-site':site}
  try{
    if(method==='GET'&&['','/','/party-games.css','/widget.js'].includes(path.slice(siteRoot.length))&&path.startsWith(siteRoot)){
      const local=path.slice(siteRoot.length)
      return files.fetch(new Request(new URL(siteRoot+(local.length<2?'/party-games.html':local),url)))
    }
    const secret=await crypto.subtle.importKey('raw',bytes(key),{name:'HMAC',hash:'SHA-256'},false,['sign'])
    const id=encode(new Uint8Array(await crypto.subtle.sign('HMAC',secret,bytes('party-player:'+playerId))))
    const auth={...access,'x-party-player':id}
    async function directory(fresh=false){
      const entry=feeds.get(site)
      if(!fresh&&entry?.key===key&&entry.root===root&&Date.now()<entry.until)return entry.data
      let response
      try{response=await send(root+'/directory',{headers:access,method:'GET',redirect:'manual',signal:AbortSignal.timeout(7000)})}catch(err){console.error('[party] directory request failed',err&&err.message?err.message:String(err));throw Error('Directory unavailable')}
      if(!response.ok){const detail=await response.text().catch(()=>'');console.error('[party] directory upstream',response.status,detail.slice(0,200));throw Error('Directory unavailable')}
      const feed=await response.json()
      const data={...feed,site,server:true,local:true,games:feed.games.map(g=>({...g,local:true}))}
      feeds.set(site,{root,key,until:Date.now()+3500,data})
      return data
    }
    async function call(user,pathname,body){
      let reply
      try{reply=await send(root+'/play'+pathname,{method:body?'POST':'GET',headers:{...auth,'content-type':'application/json'},redirect:'manual',signal:AbortSignal.timeout(12000),body:body?JSON.stringify(body):undefined})}catch(err){console.error('[party] play request failed',err&&err.message?err.message:String(err));throw Object.assign(Error('Could not update this party.'),{status:409})}
      const out=await reply.json().catch(()=>null)
      if(!reply.ok||!out){console.error('[party] play upstream',reply.status,out?.code||out?.error||'no body');throw Object.assign(Error('Could not update this party.'),{client:out?.error,status:reply.status})}
      return out
    }
    const {mine,act}=control({call,directory,base})
    if(path===siteRoot+'/directory'&&method==='GET'){
      const feed=await directory()
      return json({...feed,csrf,mine:await mine(playerId,feed)})
    }
    const action=/^\/party-games\/room\/([a-z]+)$/.exec(path)
    const session=route.exec(path)||play.exec(path)
    if(method==='POST'){
      if(Number(request.headers.get('content-length'))>1200000)return json({error:'Request too large.'},413)
      const body=await request.json()
      if(action)return json({mine:await act(playerId,action[1],body)})
      if(session?.[2]==='track')return json(await call(playerId,'/'+session[1]+'/track',{round:body.round,code:body.code,id:body.id}))
      if(path===siteRoot+'/launch'&&(await directory(true)).rooms.some(r=>r.kind==='local'&&r.id===body.id)){
        const r=await send(root+'/launch',{method:'POST',headers:{...access,'content-type':'application/json'},redirect:'manual',body:JSON.stringify({id:body.id})})
        return json(await r.json(),r.status)
      }
      return json({error:'Unknown party action.'},404)
    }
    if(path==='/api/chirpetleague/profile'){
      const me=await mine(playerId)
      if(me?.game!=='chirpetleague')return json({error:'Join a match.'},409)
      return json({userId:id.slice(0,18),username:me.roster.find(x=>x.me).name,hasProfile:false,revision:0,csrf})
    }
    const params=new URLSearchParams()
    for(const k of ['round','match','roomId'])if(url.searchParams.has(k))params.set(k,url.searchParams.get(k).slice(0,32))
    if(socket){
      if(request.headers.get('upgrade')?.toLowerCase()!=='websocket'||!/^[1-9]\d{0,9}$/.test(params.get('round')||''))return json({error:'Open a game socket.'},400)
      const reply=await send(root+'/play/'+socket[1]+'/'+socket[2]+'?round='+params.get('round'),{method:'GET',headers:{...auth,Upgrade:'websocket'},redirect:'manual'})
      if(reply.status!==101||!reply.webSocket)return json({error:'Reopen this match.'},409)
      return sockets(reply.webSocket)
    }
    const script=ticket.exec(path)
    let dest
    if(script)dest='/runtime/'+script[1]
    else if(session&&session[2]!=='track')dest='/'+session[1]+'/'+session[2]
    else if(assets.test(path)&&path.length<3000)dest='/asset/'+encode(bytes(decodeURIComponent(path)))
    if(!dest)return json({error:'Game resource missing.'},404)
    const destination=request.headers.get('sec-fetch-dest')||'empty'
    if(session?.[2]==='court'&&destination!=='iframe')return json(launchIssue(403,destination),403)
    const stream=await send(root+'/play'+dest+'?'+params,{method:'GET',redirect:'manual',headers:{...auth,'x-party-dest':destination},signal:request.signal})
    if(!stream.ok){
      const detail=await stream.clone().text().catch(()=>'')
      console.error('[party] upstream',path,stream.status,detail.replace(/\s+/g,' ').slice(0,180))
      await stream.body?.cancel().catch(()=>{})
      return json(session?.[2]==='court'?launchIssue(stream.status,destination):{error:'Reopen this match.'},stream.status>=400?stream.status:502)
    }
    const headers=new Headers({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':appOrigin?'same-site':'same-origin'})
    for(const k of ['content-type','content-encoding','cache-control','vary'])if(stream.headers.has(k))headers.set(k,stream.headers.get(k))
    const policy=stream.headers.get('content-security-policy')
    if(policy)headers.set('Content-Security-Policy',allowFraming(policy,appOrigin))
    return new Response(stream.body,{headers})
  }catch(e){
    console.error('[party] handler error',e&&e.message?e.message:String(e))
    return json({error:e.client||'Party unavailable. Refresh and try again.'},e.status>=400?e.status:409)
  }
}
