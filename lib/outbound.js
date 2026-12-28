'use strict';
// Personal model calls get a fresh TLS connection to a validated public address.
// Shared billing and search use their own fixed transport, never this code.
const https = require('node:https');
const net = require('node:net');
const dns = require('node:dns/promises');
const os = require('node:os');
const {Readable} = require('node:stream');

const denied = new net.BlockList();
for (const [ip, prefix] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
  ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
  ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],
  ['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]
]) denied.addSubnet(ip,prefix,'ipv4');
const globalV6 = new net.BlockList();
globalV6.addSubnet('2000::',3,'ipv6');
for (const [ip,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]]) {
  denied.addSubnet(ip,prefix,'ipv6');
}
for (const rows of Object.values(os.networkInterfaces())) {
  for (const {address,family} of rows || []) {
    if (net.isIP(address)) denied.addAddress(address,family===6||family==='IPv6'?'ipv6':'ipv4');
  }
}
function isPublic(address) {
  const family = net.isIP(address);
  if (family === 4) return !denied.check(address,'ipv4');
  return family === 6 && globalV6.check(address,'ipv6') && !denied.check(address,'ipv6');
}
const invalid = () => new Error('个人 API 需要可以从公网访问的 HTTPS 接口。');
async function resolveTarget(url,lookup=dns.lookup) {
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash ||
      (url.port && Number(url.port)<1024)) throw invalid();
  const host=url.hostname.replace(/^\[|\]$/g,'');
  const family=net.isIP(host);
  if(!family && (!host.includes('.') || /\.(?:local|localhost|internal|home|lan|arpa)\.?$/i.test(host)))throw invalid();
  const records=family?[{address:host,family}]:await lookup(host,{all:true,verbatim:true});
  if (!records.length || records.some(r=>!isPublic(r.address) || r.family!==net.isIP(r.address)))throw invalid();
  return records.find(r=>r.family===4)||records[0];
}
async function personalTransport(uri,{method,signal,headers,body}) {
  if(method!=='POST'||typeof body!=='string'||Buffer.byteLength(body)>4500000)throw invalid();
  const url=new URL(uri);
  const cancel=AbortSignal.any([AbortSignal.timeout(120000),...(signal?[signal]:[])]);
  cancel.throwIfAborted();
  const target=await resolveTarget(url);
  cancel.throwIfAborted();
  const outgoing={'Content-Type':'application/json',Accept:'application/json','Content-Length':Buffer.byteLength(body)};
  for(const [name,value] of Object.entries(headers)) {
    if(/^(?:authorization|x-api-key|anthropic-version|x-goog-api-key)$/i.test(name))outgoing[name]=value;
  }
  return new Promise((resolve,reject)=>{
    // Keep the original hostname for SNI and certificate checks. No proxy,
    // redirects, connection pool, or second name lookup after validation.
    const req=https.request(url,{method,headers:outgoing,signal:cancel,agent:false,
      rejectUnauthorized:true, family:target.family,autoSelectFamily:false,maxHeaderSize:16384,
      lookup(_host,options,done){
        if(options?.all)done(null,[target]);
        else done(null,target.address,target.family);
      }
    },res=>{
      const status=res.statusCode;
      if(status<200||status>=300||Number(res.headers['content-length'])>180000){
        res.destroy();
        resolve({ok:false,status:status>=300?status:502,body:null});
        return;
      }
      resolve({ok:true,status,body:Readable.toWeb(res)});
    });
    req.once('error',reject);
    req.end(body);
  });
}
module.exports={personalTransport,isPublic,resolveTarget};
