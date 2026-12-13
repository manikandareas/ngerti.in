import { quoteProjectArgument as quote } from './host'

export type RetainedRepository = {
  relativePath: string
  sourcePath: string
  path: string
  commonDir: string
  branch: string
  commit: string
}

// Git is the only component allowed to remove a registered checkout. Layout
// directories are removed using rmdir, never recursive removal.
const program = String.raw`
const fs=require('node:fs'), p=require('node:path'), cp=require('node:child_process');
const input=JSON.parse(Buffer.from(process.argv.at(-1),'base64').toString());
const {root, projectRoot, projectId, workspaceId, mode, repos}=input;
const fail=reason=>{throw Error(reason)};
const check=(condition,reason)=>{if(!condition)fail(reason)};
const stat=path=>{try{return fs.lstatSync(path)}catch(e){if(e.code==='ENOENT')return null;throw e}};
const canonical=path=>stat(path)?.isDirectory()&&fs.realpathSync(path)===path;
const git=(cwd,...args)=>{const r=cp.spawnSync('git',['-C',cwd,...args],{encoding:'utf8',maxBuffer:8*1024*1024});check(!r.error&&r.status===0,'Git metadata or operation unavailable');return r.stdout};
const common=cwd=>{check(canonical(cwd)&&git(cwd,'rev-parse','--show-toplevel').trimEnd()===cwd,'Repository identity changed');return fs.realpathSync(p.resolve(cwd,git(cwd,'rev-parse','--git-common-dir').trimEnd()))};
const branch=cwd=>git(cwd,'symbolic-ref','--quiet','--short','HEAD').trimEnd();
const head=cwd=>git(cwd,'rev-parse','--verify','HEAD').trimEnd();
const records=r=>git(r.sourcePath,'worktree','list','--porcelain','-z').split('\0').join('\n').split('\n\n').map(record=>record.split('\n'));
const registered=r=>records(r).find(fields=>fields.includes('worktree '+r.path));
const validSource=r=>{
 check(canonical(projectRoot)&&r.sourcePath===p.join(projectRoot,r.relativePath)&&r.path===p.join(root,r.relativePath)&&r.path!==r.sourcePath,'Workspace layout changed');
 const id=common(r.sourcePath);
 check(!r.commonDir||id===r.commonDir,'Source repository changed');
 return id
};
const inspect=r=>{
 const commonDir=validSource(r);
 const record=registered(r);
 check(record&&!record.some(x=>x.startsWith('locked')||x.startsWith('prunable'))&&common(r.path)===commonDir,'Worktree registration changed or locked');
 const b=branch(r.path), commit=head(r.path);
 check(record.includes('branch refs/heads/'+b)&&record.includes('HEAD '+commit),'Worktree branch changed');
 const hidden=git(r.path,'ls-files','-v','-z').split('\0').some(x=>/^[a-zS] /.test(x));
 check(!hidden,'Index hides tracked changes');
 check(git(r.path,'-c','core.fsmonitor=false','-c','core.untrackedCache=false','status','--porcelain=v1','-z','--untracked-files=all','--ignored','--ignore-submodules=none')==='', 'Tracked, untracked or ignored files have changes');
 const gd=fs.realpathSync(p.resolve(r.path,git(r.path,'rev-parse','--git-dir').trimEnd()));
 check(!['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply','sequencer','BISECT_START','index.lock'].some(name=>stat(p.join(gd,name))),'Git operation in progress');
 branch(r.sourcePath);
 git(r.sourcePath,'merge-base','--is-ancestor',commit,head(r.sourcePath));
 return {...r,commonDir,branch:b,commit}
};
const dirs=new Set();
for(const r of repos){for(let d=p.dirname(r.path);d===root||d.startsWith(root+p.sep);d=p.dirname(d))dirs.add(d)}
const verifyLayout=(allowMissing=false)=>{
 check(root===p.join(fs.realpathSync(process.env.HOME),'.ngertiin','project-worktrees',projectId,workspaceId)&&root!==projectRoot,'Not a managed worktree path');
 if(!stat(root)){check(allowMissing,'Workspace is missing');return}
 if(repos.some(r=>r.path===root))return;
 for(const d of dirs){
  if(!stat(d)&&allowMissing)continue;
  check(canonical(d),'Workspace directory changed');
  for(const name of fs.readdirSync(d)){
   const at=p.join(d,name);
   check(dirs.has(at)||repos.some(r=>r.path===at),'Untracked files outside configured repositories');
  }
 }
};
const matches=(a,b)=>['path','sourcePath','commonDir','branch','commit'].every(k=>a[k]===b[k]);
try{
 verifyLayout(mode==='recreate');
 if(mode==='preview'||mode==='remove'){
  const inspected=repos.map(inspect);
  if(mode==='preview'){process.stdout.write(JSON.stringify({eligible:true,repositories:inspected}));process.exit(0)}
  check(inspected.every((r,i)=>matches(r,repos[i])),'The workspace changed after preview');
  // Recheck immediately before each removal and never use force.
  for(const r of repos){check(matches(inspect(r),r),'The workspace changed during cleanup');git(r.sourcePath,'worktree','remove','--',r.path)}
  for(const d of [...dirs].sort((a,b)=>b.length-a.length)){if(stat(d)){check(canonical(d),'Workspace directory changed');fs.rmdirSync(d)}}
 }else{
  const existing=new Set();
  for(const r of repos){
   validSource(r);
   check(git(r.sourcePath,'rev-parse','--verify','refs/heads/'+r.branch+'^{commit}').trimEnd()===r.commit,'Preserved branch moved or is missing');
   if(stat(r.path)){
    check(common(r.path)===r.commonDir&&registered(r)&&branch(r.path)===r.branch&&head(r.path)===r.commit,'Existing checkout changed');
    existing.add(r.path);
   }else check(!registered(r)&&!records(r).some(row=>row.includes('branch refs/heads/'+r.branch)),'Branch is already checked out or registration is stale');
  }
  for(const r of repos){
   if(existing.has(r.path))continue;
   const home=fs.realpathSync(process.env.HOME);
   let d=home;
   for(const part of p.relative(home,p.dirname(r.path)).split(p.sep)){
    d=p.join(d,part);if(!stat(d))fs.mkdirSync(d);check(canonical(d),'Checkout parent changed');
   }
   git(r.sourcePath,'worktree','add','--',r.path,r.branch);
   check(common(r.path)===r.commonDir&&head(r.path)===r.commit&&branch(r.path)===r.branch,'Recreated checkout identity changed');
  }
 }
 process.stdout.write(JSON.stringify({eligible:true,repositories:repos}));
}catch(e){
 process.stdout.write(JSON.stringify({eligible:false,reason:e.message==='Git metadata or operation unavailable'?'Git operation unavailable, or branch is not merged into the source checkout':e.message}));
 if(mode!=='preview')process.exitCode=1;
}
`

export function retentionCommand(input: {
  root: string
  projectRoot: string
  projectId: string
  workspaceId: string
  mode: 'preview' | 'remove' | 'recreate'
  repos: (Omit<RetainedRepository, 'branch' | 'commit' | 'commonDir'> &
    Partial<Pick<RetainedRepository, 'branch' | 'commit' | 'commonDir'>>)[]
}) {
  const data = Buffer.from(JSON.stringify(input)).toString('base64')

  return `runner=$(command -v node || command -v bun) || exit 1; exec "$runner" -e ${quote(program)} -- ${quote(data)}`
}
