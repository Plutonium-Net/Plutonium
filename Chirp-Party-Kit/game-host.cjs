'use strict'
const path=require('node:path')
const https=require('node:https')
const {pipeline}=require('node:stream')
const {createHmac}=require('node:crypto')
const {WebSocket,WebSocketServer}=require('ws')
const {control,codePattern,socketPath}=require('./match-controls.cjs')
const web='/party-games'
const api='/api/party-partners/v1/play'
function create({origin=process.env.CHIRP_PARTY_ORIGIN||'https://chirp0.com',key=process.env.CHIRP_PARTY_KEY,request=fetch}={}){
  const source=require('./party-kit.cjs').create({origin,key,request})
  const wsServer=new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:65536})
  let stopped=false
  const headers=user=>{
    if(stopped||typeof user!=='string'||!user.trim()||user.length>200)throw Error('Sign in to play.')
    return {authorization:'Bearer '+key,'x-party-player':createHmac('sha256',key).update('party-player:'+user).digest('base64url')}
  }
  async function directory(fresh=false){
    const info=await source.directory(fresh)
    return {...info,server:true,local:true,games:info.games.map(g=>({...g,local:true}))}
  }
  async function call(user,route,body){
    const r=await request(origin+api+route,{
      method:body===undefined?'GET':'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{...headers(user),'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)
    })
    const data=await r.json().catch(()=>null)
    if(!r.ok||!data)throw Error(data?.error||'The game service is unavailable.')
    return data
  }
  const {act,mine}=control({directory,call})
  async function bound(req){
    const site=(await directory()).site
    if(req.headers.host!==new URL(site).host||(req.headers.origin&&req.headers.origin!==site))throw Error('Use the approved partner domain.')
    return site
  }
  function mount(app,{access,write,player,csrf}){
    if([access,write,player,csrf].some(f=>typeof f!=='function'))throw Error('Pass sign-in, write protection, player ID and CSRF callbacks.')
    const respond=fn=>async(req,res)=>{
      res.set('Cache-Control','private, no-store')
      try{
        await bound(req)
        const user=player(req)
        headers(user)
        res.json(await fn(user,req,res))
      }catch(e){
        const text=e.message||''
        res.status(409).json({error:/^[\p{L} \d’'.,-]{2,140}[.!]$/u.test(text)?text:'Party unavailable. Retry or check your sign-in.'})
      }
    }
    app.get(web,access,(_req,res)=>res.set('Cache-Control','no-store').sendFile(path.join(__dirname,'party-games.html')))
    for(const file of ['widget.js','party-games.css'])app.get(web+'/'+file,(_req,res)=>res.sendFile(path.join(__dirname,file)))
    app.get(web+'/directory',access,respond(async(user,req,res)=>{
      const feed=await directory()
      return {...feed,csrf:await csrf(req,res),mine:await mine(user,feed)}
    }))
    app.post(web+'/launch',access,write,respond(async(user,req)=>{
      const item=(await directory(true)).rooms.find(r=>r.id===req.body?.id&&r.kind==='local')
      if(!item)throw Error('This room has changed.')
      return source.launch({id:item.id})
    }))
    app.post(web+'/room/:action',access,write,respond(async(user,req)=>({mine:await act(user,req.params.action,req.body)})))
    app.post('/api/game-parties/:code/track',access,write,respond((user,req)=>{
      if(!codePattern.test(req.params.code))throw Error('Reopen the race.')
      const {id,code,round}=req.body||{}
      return call(user,'/'+req.params.code+'/track',{id,code,round})
    }))
    app.get('/api/chirpetleague/profile',access,respond(async(user,req,res)=>{
      const current=await mine(user)
      if(current?.game!=='chirpetleague')throw Error('Join Chirpetleague first.')
      return {userId:headers(user)['x-party-player'].slice(0,18),username:current.roster.find(m=>m.me).name,hasProfile:false,revision:0,csrf:await csrf(req,res)}
    }))
    const stream=make=>async(req,res)=>{
      try{
        await bound(req)
        const target=make(req)
        if(!target||!target.startsWith('/'))return res.status(404).end()
        const dest=req.headers['sec-fetch-dest']||'empty'
        const outbound=https.get(origin+api+target,{headers:{...headers(player(req)),'x-party-dest':dest,'accept-encoding':req.headers['accept-encoding']||'identity'}},input=>{
          if(input.statusCode!==200){
            input.resume()
            return res.status(input.statusCode>=400?input.statusCode:502).end()
          }
          const sent={'Cache-Control':input.headers['cache-control']||'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','X-Accel-Buffering':'no'}
          for(const name of ['content-type','content-security-policy','content-encoding','content-length','vary'])if(input.headers[name])sent[name]=input.headers[name]
          res.set(sent)
          res.flushHeaders()
          pipeline(input,res,()=>{})
        })
        res.once('close',()=>outbound.destroy())
        outbound.setTimeout(60000,()=>outbound.destroy(Error('Game response timed out.')))
        outbound.on('error',()=>res.headersSent?res.destroy():res.status(502).end())
      }catch{res.status(403).end()}
    }
    function query(req){
      const args=new URL(req.originalUrl,'https://play.invalid').searchParams
      const params=new URLSearchParams()
      for(const k of ['round','match','roomId'])if(args.has(k))params.set(k,args.get(k).slice(0,32))
      return '?'+params
    }
    for(const op of ['court','events','track-data']){
      app.get('/api/game-parties/:code/'+op,access,stream(req=>codePattern.test(req.params.code)?'/'+req.params.code+'/'+op+query(req):null))
    }
    app.get('/api/party/runtime/:ticket',access,stream(req=>/^[\w-]{43}\.[a-z0-9]+$/.test(req.params.ticket)?'/runtime/'+req.params.ticket:null))
    app.get(/^\/(?:game-assets\/|game-party-ui\/(?:random|polytrack|stage)\.css$|chirpetleague\/web\/|work\/play\/chirpetleague$|api\/solo\/granny28\/)/,access,stream(req=>{
      const file=decodeURIComponent(req.originalUrl.split('?')[0])
      return '/asset/'+Buffer.from(file).toString('base64url')+query(req)
    }))
    return this
  }
  function upgrade(req,socket,head,sessionPlayer){
    const m=socketPath.exec(req.url.split('?')[0])
    if(!m)return false
    const bad=()=>{if(!socket.destroyed)socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')}
    const abort=()=>socket.destroy()
    socket.once('error',abort)
    const timer=setTimeout(abort,12000)
    socket.once('close',()=>clearTimeout(timer))
    Promise.resolve().then(async()=>{
      const site=await bound(req)
      if(req.headers.origin!==site||req.headers.upgrade?.toLowerCase()!=='websocket')return bad()
      const round=new URL(req.url,site).searchParams.get('round')
      if(!/^[1-9]\d{0,9}$/.test(round||''))return bad()
      const user=await sessionPlayer(req)
      if(socket.destroyed)return
      const upstream=new WebSocket('wss://'+new URL(origin).host+api+'/'+m[1]+'/'+m[2]+'?round='+round,{headers:headers(user),handshakeTimeout:8000,maxPayload:4194304,perMessageDeflate:false,followRedirects:false})
      const stop=()=>{if(upstream.readyState<2)upstream.terminate()}
      socket.once('close',stop)
      upstream.on('error',abort)
      upstream.once('close',abort)
      upstream.once('open',()=>{
        if(socket.destroyed)return stop()
        clearTimeout(timer)
        wsServer.handleUpgrade(req,socket,head,peer=>{
          upstream.removeListener('close',abort)
          upstream.on('close',()=>peer.close())
          const link=(from,to)=>from.on('message',(data,isBinary)=>{
            if(to.readyState!==1)return
            if(to.bufferedAmount>2097152)return to.close(1013,'Reconnect to this match.')
            to.send(data,{binary:isBinary})
          })
          link(peer,upstream)
          link(upstream,peer)
          let live=true
          const pulse=setInterval(async()=>{
            if(!live||stopped)return peer.terminate()
            live=false
            peer.ping()
            try{if(await sessionPlayer(req)!==user)peer.terminate()}catch{peer.terminate()}
          },25000)
          pulse.unref()
          peer.on('pong',()=>{live=true})
          peer.on('close',()=>{clearInterval(pulse);stop()})
          peer.on('error',stop)
        })
      })
    }).catch(bad)
    return true
  }
  async function close(){
    stopped=true
    for(const peer of wsServer.clients)peer.terminate()
    wsServer.close()
    await source.close()
  }
  return {mount,directory,mine,act,upgrade,close}
}
module.exports={create}
