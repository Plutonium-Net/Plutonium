import controls from './match-controls.cjs'
const {control,socketPath}=controls
const siteRoot='/party-games'
const api='/api/party-partners/v1'
const encode=s=>btoa(String.fromCharCode(...s)).replaceAll('/','_').replaceAll('+','-').replace(/=+$/,'')
const bytes=s=>new TextEncoder().encode(s)
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
const assets=/^\/(?:game-assets\/|game-party-ui\/(?:random|polytrack|stage)\.css$|chirpetleague\/web\/|work\/play\/chirpetleague$|api\/solo\/granny28\/)/
const route=/^\/api\/game-parties\/([A-Z2-9]{8})\/(court|events|track-data|track)$/
const ticket=/^\/api\/party\/runtime\/([\w-]{43}\.[a-z0-9]+)$/
let cache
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
export async function gameServer(request,env,{playerId,csrf,files=env.ASSETS,send=fetch,delegated=false,site=null,publicBase=''}={}){
  const url=new URL(request.url),path=url.pathname,method=request.method,originSite=site||url.origin
  if(!handlesParty(path))return null
  if(typeof playerId!=='string'||!playerId.trim()||playerId.length>200||typeof csrf!=='string'||csrf.length<16)return json({error:'Sign in first.'},401)
  const key=env.CHIRP_PARTY_KEY,origin=env.CHIRP_PARTY_ORIGIN||'https://chirp0.com'
  if(!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,63}$/.test(origin)||(!delegated&&!/^cpg_[\w-]{43}$/.test(key||'')))return json({error:'Game server settings are incomplete.'},503)
  if(method!=='GET'&&method!=='POST')return json({error:'Invalid game action.'},405)
  const socket=socketPath.exec(path)
  if((socket||method==='POST')&&request.headers.get('origin')!==originSite)return json({error:'Open the game on this site.'},403)
  if(method==='POST'&&(request.headers.get('x-csrf-token')!==csrf||!request.headers.get('content-type')?.startsWith('application/json')))return json({error:'Refresh before playing.'},403)
  const root=origin+api
  const access=delegated?{}:{authorization:'Bearer '+key}
  try{
    if(method==='GET'&&['','/','/party-games.css','/widget.js'].includes(path.slice(siteRoot.length))&&path.startsWith(siteRoot)){
      const local=path.slice(siteRoot.length)
      return files.fetch(new Request(new URL(siteRoot+(local.length<2?'/party-games.html':local),url)))
    }
    const secret=delegated?null:await crypto.subtle.importKey('raw',bytes(key),{name:'HMAC',hash:'SHA-256'},false,['sign'])
    const id=delegated?'':encode(new Uint8Array(await crypto.subtle.sign('HMAC',secret,bytes('party-player:'+playerId))))
    const auth={...access,...(delegated?{}:{'x-party-player':id}),'x-party-site':originSite}
    async function directory(fresh=false){
      if(fresh||!cache||cache.key!==key||cache.root!==root||Date.now()>=cache.until){
        const response=await send(root+'/directory',{headers:access,method:'GET',redirect:'error',signal:AbortSignal.timeout(7000)})
        if(!response.ok)throw Error('Directory unavailable')
        const data=await response.json()
        if(data.site!==originSite)throw Error('Wrong site')
        cache={root,key,until:Date.now()+3500,data:{...data,server:true,local:true,games:data.games.map(g=>({...g,local:true}))}}
      }
      if(cache.data.site!==originSite)throw Error('Wrong site')
      return cache.data
    }
    async function call(user,pathname,body){
      const reply=await send(root+'/play'+pathname,{method:body?'POST':'GET',headers:{...auth,'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(12000),body:body?JSON.stringify(body):undefined})
      const out=await reply.json().catch(()=>null)
      if(!reply.ok||!out)throw Object.assign(Error('Could not update this party.'),{client:out?.error,status:reply.status})
      return out
    }
    const {mine,act}=control({call,directory,base:publicBase})
    if(path===siteRoot+'/directory'&&method==='GET'){
      const feed=await directory()
      return json({...feed,csrf,mine:await mine(playerId,feed)})
    }
    const action=/^\/party-games\/room\/([a-z]+)$/.exec(path)
    const session=route.exec(path)
    if(method==='POST'){
      if(Number(request.headers.get('content-length'))>1200000)return json({error:'Request too large.'},413)
      const body=await request.json()
      if(action)return json({mine:await act(playerId,action[1],body)})
      if(session?.[2]==='track')return json(await call(playerId,'/'+session[1]+'/track',{round:body.round,code:body.code,id:body.id}))
      if(path===siteRoot+'/launch'&&(await directory(true)).rooms.some(r=>r.kind==='local'&&r.id===body.id)){
        const r=await send(root+'/launch',{method:'POST',headers:{...access,'content-type':'application/json'},redirect:'error',body:JSON.stringify({id:body.id})})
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
      const reply=await send(root+'/play/'+socket[1]+'/'+socket[2]+'?round='+params.get('round'),{method:'GET',headers:{...auth,Upgrade:'websocket'},redirect:'error'})
      if(reply.status!==101||!reply.webSocket)return json({error:'Reopen this match.'},409)
      return sockets(reply.webSocket)
    }
    const script=ticket.exec(path)
    let dest
    if(script)dest='/runtime/'+script[1]
    else if(session&&session[2]!=='track')dest='/'+session[1]+'/'+session[2]
    else if(assets.test(path)&&path.length<3000)dest='/asset/'+encode(bytes(decodeURIComponent(path)))
    if(!dest)return json({error:'Game resource missing.'},404)
    const stream=await send(root+'/play'+dest+'?'+params,{method:'GET',redirect:'error',headers:{...auth,'x-party-dest':request.headers.get('sec-fetch-dest')||'empty'},signal:request.signal})
    if(!stream.ok)return json({error:'Reopen this match.'},stream.status>=400?stream.status:502)
    const headers=new Headers({'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'})
    for(const k of ['content-type','content-security-policy','content-encoding','cache-control','vary'])if(stream.headers.has(k))headers.set(k,stream.headers.get(k))
    return new Response(stream.body,{headers})
  }catch(e){
    return json({error:e.client||'Party unavailable. Refresh and try again.'},e.status>=400?e.status:409)
  }
}
