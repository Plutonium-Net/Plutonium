'use strict'
const {httpsOrigin}=require('./party-origin.cjs')
function sameSite(site,origin,context,required=false,document=false){
  if(!site||((required||origin!=null)&&httpsOrigin(origin)!==site))return false
  return !context||context==='same-origin'||(!required&&document)
}
function fromHost(req,trust){
  const host=req.headers.host
  if(typeof host!=='string'||!host)return ''
  if(!req.socket?.encrypted){
    const address=req.socket?.remoteAddress
    const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)
    if(req.headers['x-forwarded-proto']!=='https'||!(local||req.secure||trust?.(address,0)))return ''
  }
  return httpsOrigin('https://'+host)
}
function guard(app){
  const trust=typeof app.set==='function'?app.get('trust proxy fn'):undefined
  function bind(req,upgrade=false){
    const site=fromHost(req,trust)
    const h=req.headers
    const page=req.method==='GET'&&h['sec-fetch-dest']==='document'&&/^\/party-games\/?(?:\?|$)/.test(req.url)
    if(!sameSite(site,h.origin,h['sec-fetch-site'],upgrade||req.method==='POST',page))return ''
    req.partySite=site
    return site
  }
  function check(req,res,next){
    if(!bind(req))return res.set('Cache-Control','private, no-store').status(403).json({error:'Open the game on this HTTPS site.'})
    next()
  }
  return {bind,check}
}
function cache(limit=64){
  const entries=new Map()
  return {
    get(site){return entries.get(site)},
    set(site,entry){
      if(entries.has(site))entries.delete(site)
      else if(entries.size>=limit)entries.delete(entries.keys().next().value)
      entries.set(site,entry)
    },
    clear(){entries.clear()}
  }
}
module.exports={sameSite,guard,cache}
