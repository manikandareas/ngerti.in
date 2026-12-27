// Fixed host program. Parameters are always passed separately as data.
export const discoveryProgram = String.raw`
const fs = await import('node:fs/promises');
const path = await import('node:path');
const root = path.normalize(process.argv.at(-1));
if (await fs.realpath(root) !== root) process.exit(1);
const queue = [['',0]], folders=[];
let visited=0, truncated=false;
while(queue.length && folders.length<100 && visited<3000){
 const [rel,depth]=queue.shift(); const dir=path.join(root,rel);
 if(await fs.realpath(dir).catch(()=>null)!==dir) continue;
 if(rel){ const marker=await fs.lstat(path.join(dir,'.git')).catch(()=>null); if(marker && !marker.isSymbolicLink() && (marker.isFile()||marker.isDirectory())) folders.push(rel); }
 if(depth>=5){truncated=true;continue;}
 const entries=await fs.opendir(dir).catch(()=>null); if(!entries) continue;
 for await(const entry of entries){
  if(++visited>3000){truncated=true;break;}
  if(!entry.isDirectory()||entry.isSymbolicLink()||['.git','node_modules','.ngertiin','.venv','vendor','target','dist'].includes(entry.name)) continue;
  queue.push([rel?rel+'/'+entry.name:entry.name,depth+1]);
 }
}
process.stdout.write(JSON.stringify({folders:folders.sort(),truncated:truncated||queue.length>0}));
`
