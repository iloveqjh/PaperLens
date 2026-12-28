'use strict';
// Called locally by the Windows updater with a private stdin pipe. No listener,
// command-line passwords, account overwrite, or browser/admin privileges.
const path=require('node:path');
const fs=require('node:fs/promises');
const {createAccounts,AccountError}=require('./accounts');
async function provision(dir,body){
  try{
    if(!(await fs.lstat(dir)).isDirectory())return 'FAILED';
    const accounts=createAccounts({PL_ACCOUNT_DIR:dir});
    await accounts.provisionOwner(body);
    // Exercise the login path in process, without printing or saving a token.
    const req={paperSecure:true,headers:{}};
    const res={setHeader(name,value){if(name==='Set-Cookie')req.headers.cookie=value.split(';')[0];}};
    const profile=await accounts.login(req,res,body);
    const current=await accounts.current(req);
    await accounts.logout(req,{setHeader(){}});
    if(!profile.unlimited||!current?.unlimited||await accounts.current(req))return 'FAILED';
    return 'CREATED';
  }catch(err){
    if(err instanceof AccountError&&err.status===409)return 'CONFLICT';
    if(err instanceof AccountError&&err.status===400)return 'INVALID';
    return 'FAILED';
  }
}
async function main(){
  if(process.argv.length!==2||process.stdin.isTTY)return 'INVALID';
  let raw='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){
    raw+=chunk;
    if(raw.length>4096)return 'INVALID';
  }
  const data=JSON.parse(raw.replace(/^\uFEFF/,''));
  return provision(path.resolve(__dirname,'../../state/profiles'),data);
}
if(require.main===module)main().then(result=>process.stdout.write(result)).catch(()=>process.stdout.write('FAILED'));
module.exports={provision};
