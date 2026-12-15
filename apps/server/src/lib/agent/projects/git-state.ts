import { quoteProjectArgument as quote } from './host'

// Hash the same status that is shown to the user. Include changed file bytes,
// not only their status letters. Remote credentials never leave the host.
const program = String.raw`
import hashlib,os,stat,subprocess,sys
os.environ["GIT_OPTIONAL_LOCKS"]="0"
def git(*args,optional=False):
    result=subprocess.run(["git","--no-pager","--literal-pathspecs",*args],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    if result.returncode and not optional: raise SystemExit(1)
    return result.stdout
status=git("status","--porcelain=v1","-z","--branch","--untracked-files=all")
digest=hashlib.sha256()
def include(value):
    digest.update(len(value).to_bytes(8,"big"))
    digest.update(value)
include(status)
include(git("rev-parse","--verify","HEAD",optional=True))
include(git("symbolic-ref","-q","HEAD",optional=True))
include(git("ls-files","--stage","-z"))
include(git("for-each-ref","--format=%(refname) %(objectname) %(symref)","refs/heads","refs/remotes"))
include(git("config","--null","--get-regexp","^remote\\.",optional=True))
fields=iter(status.split(b"\x00")[1:])
budget=64*1024*1024
root=os.getcwdb()
for entry in fields:
    if not entry: continue
    if b"R" in entry[:2] or b"C" in entry[:2]: next(fields,None)
    name=entry[3:]
    if not name or os.path.isabs(name) or b".." in name.split(b"/"): raise SystemExit(1)
    if os.path.commonpath([root,os.path.realpath(os.path.dirname(name))])!=root: raise SystemExit(1)
    try:
        st=os.lstat(name)
        include(str((st.st_mode,st.st_ino,st.st_size,st.st_mtime_ns,st.st_ctime_ns)).encode())
        if stat.S_ISLNK(st.st_mode): include(os.readlink(name))
        elif stat.S_ISREG(st.st_mode) and st.st_size<=budget:
            with os.fdopen(os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),"rb") as file:
                if not stat.S_ISREG(os.fstat(file.fileno()).st_mode): raise SystemExit(1)
                file_hash=hashlib.sha256()
                remaining=st.st_size+1
                while remaining>0:
                    chunk=file.read(min(65536,remaining))
                    if not chunk: break
                    file_hash.update(chunk)
                    remaining-=len(chunk)
                include(file_hash.digest())
            budget-=st.st_size
    except FileNotFoundError: include(b"missing")
revision=digest.hexdigest()
if len(sys.argv)>1:
    if revision!=sys.argv[1]: raise SystemExit(19)
else:
    sys.stdout.buffer.write(revision.encode()+b"\n"+status)
`

export const gitStateCommand = 'python3 -I -c ' + quote(program)
export const guardGitState = (expected?: string) =>
  expected ? gitStateCommand + ' ' + quote(expected) + ' || exit 19; ' : 'exit 19; '
