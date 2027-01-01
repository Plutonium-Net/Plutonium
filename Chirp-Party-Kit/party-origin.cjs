'use strict'
function httpsOrigin(value){
  if(typeof value!=='string'||value.length>1024||!/^https:\/\/[^\s/\\@?#,%]+$/i.test(value)||value.endsWith(':'))return ''
  try{
    const url=new URL(value)
    const host=url.hostname
    if(!host||url.protocol!=='https:'||url.username||url.password||url.port==='0')return ''
    if(!host.startsWith('[')){
      const name=host.replace(/\.$/,'')
      if(name.length>253||!name.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))return ''
    }
    return url.origin
  }catch{return ''}
}
module.exports={httpsOrigin}
