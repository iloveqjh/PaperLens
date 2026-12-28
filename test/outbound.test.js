'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {resolveTarget,isPublic}=require('../lib/outbound');
test('模型地址仅连接公网 HTTPS，兼容 IPv4、IPv6 和自定义端口',async()=>{
  for(const address of ['10.0.1.1','172.21.10.1','127.0.0.1','::1','::ffff:127.0.0.1','fe80::1','2001:db8::1','169.254.0.1','192.168.1.1','100.64.0.1','224.2.1.1','198.18.0.1']){
    assert.equal(isPublic(address),false,address);
  }
  const v4={address:'1.1.1.1',family:4},v6={address:'2606:4700:4700::1111',family:6};
  const host=new URL('https://model.example.org:8443/v1');
  assert.deepEqual(await resolveTarget(host,async()=>[v6,v4]),v4);
  assert.deepEqual(await resolveTarget(host,async()=>[v6]),v6);
  await assert.rejects(resolveTarget(host,async()=>[v6,{address:'127.0.0.1',family:4}]));
  for(const url of ['http://example.org','https://example.org:80','https://user@example.org','https://example.org/x?key=abcd','https://[::1]/','https://localhost/']){
    await assert.rejects(resolveTarget(new URL(url),async()=>[v4]));
  }
});
