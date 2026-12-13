import { hasAsciiControl } from './path-characters'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { findGithubInstallation } from '@/lib/byos/account'
import { credentialSource } from '../db'
import { resourceCredentialAllowed } from '../session-resource-lookup'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

export const githubRepository = z
  .string()
  .max(140)
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/)
  .refine((name) => !['.', '..'].includes(name.split('/')[1]!))
export const remoteName = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]*$/)
export const gitCommit = z.string().regex(/^[a-f0-9]{40,64}$/)
export const pullBranch = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (ref) =>
      !ref.startsWith('-') &&
      !hasAsciiControl(ref) &&
      !/[ ~^:?*[\\]/u.test(ref) &&
      !ref.includes('..') &&
      !ref.includes('@{') &&
      !ref.startsWith('refs/'),
  )
const remoteSchema = z.object({
  name: remoteName,
  fetch: githubRepository.nullable(),
  push: githubRepository.nullable(),
})
const checkoutSchema = z.object({
  head: pullBranch.nullable(),
  commit: gitCommit.nullable(),
  dirty: z.boolean(),
  remotes: z.array(remoteSchema).max(64),
  truncated: z.boolean(),
})

export type PullCheckout = z.infer<typeof checkoutSchema>

// Remote URLs may contain credentials. Parse effective fetch/push URLs on the
// Computer and return only verified github.com repository names, never URLs.
const contextProgram = String.raw`
const cp=require('node:child_process'); const fs=require('node:fs');
const cwd=process.argv.at(-1);
const git=(...args)=>{const r=cp.spawnSync('git',['-C',cwd,...args],{encoding:'utf8',maxBuffer:2*1024*1024});return r.status===0&&!r.error?r.stdout.trimEnd():null;};
if(fs.realpathSync(cwd)!==cwd||git('rev-parse','--show-toplevel')!==cwd)process.exit(1);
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

export function pullContextCommand(path: string) {
  return `runner=$(command -v node || command -v bun) || exit 1; exec "$runner" -e ${quote(contextProgram)} -- ${quote(path)}`
}
export async function readPullCheckout(scope: ProjectScope, checkout: TaskCheckout) {
  const result = await runProjectCommand(
    scope,
    checkout.computer,
    pullContextCommand(checkout.path),
  )

  if (result.exitCode)
    throw new AppError(
      409,
      'project_git_unavailable',
      'The selected Git checkout could not be read.',
    )
  try {
    return checkoutSchema.parse(JSON.parse(result.stdout))
  } catch {
    throw new AppError(502, 'project_host_invalid', 'The computer returned invalid Git metadata.')
  }
}
export async function pullInstallations(task: AgentConversation) {
  if (!task.teamId) return []
  const { credentialAccess } = await credentialSource(task)
  const ids = (credentialAccess?.githubInstallationIds ?? [])
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0)
  const results = await Promise.all(
    [...new Set(ids)].map(async (id) => {
      if (
        !(await resourceCredentialAllowed(task, { provider: 'github', integrationId: String(id) }))
      )
        return null
      const binding = await findGithubInstallation(new ObjectId(task.teamId!), id)

      return binding ? { id, label: binding.accountLogin } : null
    }),
  )

  return results.filter((item) => item !== null)
}
