// Fixed host program. Parameters are always passed separately as data.
export const contextProgram = String.raw`
const cp=require('node:child_process'); const fs=require('node:fs');
const cwd=process.argv.at(-1);
const git=(...args)=>{const r=cp.spawnSync(process.platform==='win32' ? process.env.NGERTIIN_PROJECT_GIT : 'git',['-C',cwd,...args],{encoding:'utf8',maxBuffer:2*1024*1024});return r.status===0&&!r.error?r.stdout.trimEnd():null;};
if(fs.realpathSync(cwd)!==require('node:path').normalize(cwd)||git('rev-parse','--show-toplevel')!==cwd)process.exit(1);
const repo=value=>{
 let path; const scp=/^(?:[^@/:\s]+@)?github\.com:([^?#]+)$/i.exec(value);
 if(scp)path=scp[1];else{
  let url;try{url=new URL(value)}catch{return null;}
  if(url.search||url.hash)return null;
  if(url.protocol==='https:'&&url.hostname==='github.com'&&(!url.port||url.port==='443'))path=url.pathname.slice(1);
  else if(url.protocol==='ssh:'&&(url.hostname==='github.com'&&(!url.port||url.port==='22')||url.hostname==='ssh.github.com'&&url.port==='443'))path=url.pathname.slice(1);
  else return null;
 }
 path=path.replace(/\/$/,'').replace(/\.git$/i,'');
 return /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(path)&&!['.','..'].includes(path.split('/')[1])?path:null;
};
const effective=(name,push)=>{
 const text=git('remote','get-url',...(push?['--push']:[]),'--all','--',name);
 if(!text)return null;const urls=text.split('\n'); const repos=urls.map(repo);
 return repos.every(name=>name&&name.toLowerCase()===repos[0]?.toLowerCase())?repos[0]:null;
};
const all=git('remote');if(all===null)process.exit(1);const names=all.split('\n').filter(Boolean);
const status=git('status','--porcelain=v1','--untracked-files=all');if(status===null)process.exit(1);
const remotes=names.slice(0,64).filter(name=>/^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,255}$/.test(name)).map(name=>({name,fetch:effective(name,false),push:effective(name,true)}));
process.stdout.write(JSON.stringify({head:git('symbolic-ref','--quiet','--short','HEAD'),commit:git('rev-parse','--verify','HEAD'),dirty:!!status,remotes,truncated:names.length>64}));
`
