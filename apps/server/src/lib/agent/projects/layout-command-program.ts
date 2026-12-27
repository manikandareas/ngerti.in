// Fixed host program. Parameters are always passed separately as data.
export const layoutProgram = String.raw`
const fs = require('node:fs');
const nativePath = require('node:path');
const cp = require('node:child_process');
const wire = value => process.platform === 'win32' ? value.replaceAll('\\','/') : value;
const real = value => wire(fs.realpathSync(value));
const path = process.platform !== 'win32' ? nativePath : {
 ...nativePath.posix, isAbsolute:nativePath.isAbsolute,
 relative:(a,b)=>wire(nativePath.relative(a,b)),
 resolve:(...parts)=>wire(nativePath.resolve(...parts))
};
const input=JSON.parse(Buffer.from(process.argv.at(-1),'base64').toString('utf8'));
const root=input.path, repos=input.repositories;
const stat=p=>{try{return fs.lstatSync(p)}catch(e){if(e.code==='ENOENT') return null; throw e;}};
const requireValue=(value)=>{if(!value) throw Error('layout mismatch');};
const canonical=p=>{const s=stat(p); return s?.isDirectory()&&!s.isSymbolicLink()&&real(p)===p;};
const git=(cwd,...args)=>{const r=cp.spawnSync(process.platform==='win32' ? process.env.NGERTIIN_PROJECT_GIT : 'git',['-C',cwd,...args],{encoding:'utf8',maxBuffer:8*1024*1024});if(r.status!==0||r.error) throw Error('Git operation failed');return r.stdout;};
const repoIdentity=(p,common)=>canonical(p)&&git(p,'rev-parse','--show-toplevel').trimEnd()===p&&real(path.resolve(p,git(p,'rev-parse','--git-common-dir').trimEnd()))===common;
const worktrees=(r)=>git(r.sourcePath,'worktree','list','--porcelain','-z').split('\0');
const createdDirs=[];
const makeDir=(p)=>{if(!stat(p)){fs.mkdirSync(p);createdDirs.push(p);} requireValue(canonical(p));};
const ensurePath=(base,dest,remember=true)=>{
 requireValue(canonical(base));
 const rel=path.relative(base,dest); requireValue(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel));
 let dir=base;
 for(const part of rel.split(path.sep).filter(Boolean)){dir=path.join(dir,part); if(remember)makeDir(dir);else{if(!stat(dir))fs.mkdirSync(dir);requireValue(canonical(dir));}}
};
let owned=false;
try{
 requireValue(path.isAbsolute(root)&&path.dirname(path.dirname(path.dirname(root)))===path.join(real(process.env.HOME),'.ngertiin'));
 if(stat(root)) process.exit(32);
 for(const r of repos){
  requireValue(path.join(root,r.relativePath)===r.path&&repoIdentity(r.sourcePath,r.commonDir));
  requireValue(git(r.sourcePath,'rev-parse','--verify','--end-of-options',r.baseCommit+'^{commit}').trimEnd()===r.baseCommit);
  git(r.sourcePath,'check-ref-format','--branch',r.branch);
  const check=cp.spawnSync(process.platform==='win32' ? process.env.NGERTIIN_PROJECT_GIT : 'git',['-C',r.sourcePath,'show-ref','--verify','--quiet','refs/heads/'+r.branch]);
  requireValue(check.status===1&&!check.error);
 }
 ensurePath(real(process.env.HOME),path.dirname(root),false);
 fs.mkdirSync(root); owned=true; createdDirs.push(root);
 for(const r of repos){
  ensurePath(root,path.dirname(r.path));
  requireValue(!stat(r.path));
  git(r.sourcePath,'worktree','add','-b',r.branch,'--',r.path,r.baseCommit);
  requireValue(repoIdentity(r.path,r.commonDir)&&git(r.path,'symbolic-ref','--short','HEAD').trimEnd()===r.branch&&git(r.path,'rev-parse','HEAD').trimEnd()===r.baseCommit);
 }
 process.exit(0);
}catch(error){
 if(!owned) process.exit(stat(root)?32:31);
 let partial=false;
 for(const r of [...repos].reverse()){
  try{
   const fields=worktrees(r), registered=fields.includes('worktree '+r.path);
   if(stat(r.path)){
    if(registered){
     requireValue(repoIdentity(r.path,r.commonDir)&&git(r.path,'symbolic-ref','--short','HEAD').trimEnd()===r.branch&&git(r.path,'rev-parse','HEAD').trimEnd()===r.baseCommit);
     requireValue(git(r.path,'status','--porcelain=v1','--untracked-files=all','--ignored')==='');
     git(r.sourcePath,'worktree','remove','--',r.path);
    } else { requireValue(canonical(r.path)); fs.rmdirSync(r.path); }
   }else if(registered) partial=true;
   if(worktrees(r).includes('branch refs/heads/'+r.branch)) partial=true;
  }catch{partial=true;}
 }
 for(const dir of createdDirs.reverse()){
  try{if(stat(dir)){requireValue(canonical(dir));fs.rmdirSync(dir);}}catch{partial=true;}
 }
 process.exit(partial?32:31);
}
`
