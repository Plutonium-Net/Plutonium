'use strict'
const emojis=Object.freeze(['👍','❤️','😂','🔥','👏','🎉'])
const threads=new WeakMap()
function get(messages){
  if(!threads.has(messages))threads.set(messages,{seq:0,events:[],typing:new Map(),votes:new Map(),limits:new Map()})
  return threads.get(messages)
}
function prune(s,messages,seats,now){
  for(const key of s.limits.keys())if(!seats.has(key))s.limits.delete(key)
  for(const [key,until] of s.typing)if(!seats.has(key)||until<=now)s.typing.delete(key)
  for(const [id,votes] of s.votes){
    if(!messages.some(m=>m.id===id))s.votes.delete(id)
    else for(const key of votes.keys())if(!seats.has(key))votes.delete(key)
  }
}
function snapshot(messages,seats,info,now=Date.now()){
  const s=get(messages)
  prune(s,messages,seats,now)
  function add(kind,text){
    s.events.push({sequence:++s.seq,at:now,kind,text})
    if(s.events.length>20)s.events.shift()
  }
  const old=s.last
  if(!old)add('open','Party created')
  else{
    for(const [key,m] of s.names)if(!seats.has(key))add('leave',m.name+' left')
    for(const [key,m] of seats)if(!s.names.has(key))add('join',m.name+' joined')
    if(old.visibility!==info.visibility)add('visibility',info.visibility==='public'?'Listed publicly':'Party made private')
    if(old.game!==info.game)add('game','Switched to '+info.title)
    if(old.map!==info.map&&info.map&&old.game===info.game)add('map','Arena changed to '+info.map)
    if(info.started&&(!old.started||old.game!==info.game||old.round!==info.round||old.heat!==info.heat))add('start',info.title+' started')
    if(old.phase!==info.phase&&info.phase==='ended')add('end','Round ended')
  }
  s.names=new Map(seats)
  s.last={...info}
  return {social:true,activity:s.events.slice(),typing:[...s.typing].map(([key,until])=>({slot:[...seats.keys()].indexOf(key)+1,name:seats.get(key).name,remaining:until-now}))}
}
function reactionList(messages,id,viewer){
  const votes=get(messages).votes.get(id)
  if(!votes?.size)return []
  const counts=new Map()
  for(const v of votes.values())counts.set(v,(counts.get(v)||0)+1)
  return emojis.filter(e=>counts.has(e)).map(emoji=>({emoji,count:counts.get(emoji),mine:votes.get(viewer)===emoji}))
}
function input(kind,data){
  if(kind==='typing'&&typeof data?.active==='boolean')return {kind,active:data.active}
  if(kind==='react'&&Number.isSafeInteger(data?.id)&&data.id>0&&(data.emoji===''||emojis.includes(data.emoji)))return {kind,id:data.id,emoji:data.emoji}
  throw Error('Choose a supported chat action.')
}
function apply(messages,key,data,now=Date.now()){
  const s=get(messages),op=input(data?.kind,data)
  const bucket=s.limits.get(key)||{typing:[],react:[]}
  s.limits.set(key,bucket)
  const recent=bucket[op.kind]=bucket[op.kind].filter(at=>now-at<5000)
  if(recent.length>=(op.kind==='typing'?6:10))throw Error('Wait a moment before trying again.')
  recent.push(now)
  if(op.kind==='typing'){
    if(!op.active)return s.typing.delete(key)
    if((s.typing.get(key)||0)>now+3300)return false
    s.typing.set(key,now+4500)
    return true
  }
  if(!messages.some(m=>m.id===op.id))throw Error('That message has expired.')
  if(!s.votes.has(op.id))s.votes.set(op.id,new Map())
  const votes=s.votes.get(op.id)
  if(!op.emoji)return votes.delete(key)
  if(votes.get(key)===op.emoji)return false
  votes.set(key,op.emoji)
  return true
}
const sent=(messages,key)=>get(messages).typing.delete(key)
module.exports={snapshot,reactionList,input,apply,sent}
