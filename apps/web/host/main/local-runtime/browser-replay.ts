// The encoder lives in a separate, empty Chromium context. No recorder scripts
// or media are exposed to the page under test, and no desktop audio is captured.
import type { Cdp } from './cli-chromium.ts'
import type { ProjectPage } from './project-page.ts'

const setup = `(() => {
 const canvas=document.createElement('canvas')
 canvas.width=1280
 canvas.height=800
 const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true})
 const stream=canvas.captureStream(30)
 const track=stream.getVideoTracks()[0]
 const mimeType=['video/mp4;codecs=avc1.42001f','video/webm;codecs=vp8'].find(m=>MediaRecorder.isTypeSupported(m))
 if(!mimeType)throw Error('No supported video codec')
 const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2500000})
 const parts=[]
 let size=0,frames=0
 recorder.ondataavailable=e=>{parts.push(e.data);size+=e.data.size}
 const done=new Promise((resolve,reject)=>{
   recorder.onstop=()=>{track.stop();window.video=new Blob(parts,{type:mimeType});parts.length=0;resolve(video.size)}
   recorder.onerror=()=>reject(Error('Encoding failed'))
 })
 let img,move,ring,timer
 const arrow=new Path2D('M0 0 L2 24 L8 18 L13 28 L18 25 L13 15 L22 14 Z')
 function position(now){
   const t=1-Math.pow(1-Math.min(1,(now-move.at)/300),3)
   return {x:move.from.x+(move.x-move.from.x)*t,y:move.from.y+(move.y-move.from.y)*t}
 }
 function paint(){
   clearTimeout(timer)
   const now=performance.now()
   if(img){
     const scale=Math.min(canvas.width/img.width,canvas.height/img.height)
     const w=img.width*scale,h=img.height*scale
     ctx.fillStyle='#181818';ctx.fillRect(0,0,1280,800)
     ctx.drawImage(img,(1280-w)/2,(800-h)/2,w,h)
     if(move){
       const point=position(now)
       ctx.save()
       ctx.translate((1280-w)/2,(800-h)/2)
       if(ring && now-ring.at<400){
         const t=(now-ring.at)/400
         ctx.strokeStyle='rgba(255,122,32,'+(1-t)+')'
         ctx.lineWidth=3;ctx.beginPath();ctx.arc(ring.x*w/1440,ring.y*h/900,5+t*20,0,2*Math.PI);ctx.stroke()
       }
       ctx.translate(point.x*w/1440,point.y*h/900)
       ctx.lineWidth=3;ctx.strokeStyle='white';ctx.stroke(arrow);ctx.fillStyle='#f97316';ctx.fill(arrow);ctx.restore()
       if(now-move.at<300 || (ring && now-ring.at<400))timer=setTimeout(paint,1000/30)
     }
     frames++
   }else{
     ctx.fillStyle='#181818';ctx.fillRect(0,0,1280,800)
     ctx.fillStyle='#ddd';ctx.font='24px system-ui';ctx.textAlign='center';ctx.fillText('Recording paused',640,400)
   }
 }
 window.cursor=({x,y,click})=>{
   const at=performance.now()
   if(!move||move.x!==x||move.y!==y)move={from:move?position(at):{x,y},x,y,at}
   if(click)ring={x,y,at}
   paint()
 }
 window.draw=async src=>{
   // Avoid retaining per-frame data URLs in Chromium's resource cache.
   const next=src?await createImageBitmap(new Blob([Uint8Array.fromBase64 ?
     Uint8Array.fromBase64(src) : Uint8Array.from(atob(src),c=>c.charCodeAt(0))
   ],{type:'image/jpeg'}),{resizeWidth:1280,resizeHeight:800}):null
   img?.close()
   img=next
   if(!img)move=ring=null
   paint()
   return size
 }
 window.finish=async()=>{
   clearTimeout(timer)
   // Let Chromium deliver the last canvas paint before stopping the muxer.
   const video=document.createElement('video')
   video.muted=true
   video.srcObject=stream
   const presented=new Promise(resolve=>video.requestVideoFrameCallback(resolve))
   void video.play().catch(()=>{})
   paint()
   await Promise.race([presented,new Promise(resolve=>setTimeout(resolve,200))])
   video.srcObject=null
   clearTimeout(timer);img?.close();img=null
   recorder.stop();const bytes=await done;return frames?bytes:0
 }
 window.read=async offset=>{
   const bytes=new Uint8Array(await video.slice(offset,offset+262144).arrayBuffer())
   let s=''
   for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
   return btoa(s)
 }
 recorder.start(1000)
 return mimeType.split(';')[0]
})()`

export async function startReplay(cdp: Cdp, page: ProjectPage, run: string) {
  const { browserContextId } = await cdp.send<{ browserContextId: string }>(
    'Target.createBrowserContext',
    { disposeOnDetach: true },
  )
  const dispose = () =>
    cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})

  try {
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
      browserContextId,
      url: 'about:blank',
      background: true,
    })
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
      targetId,
      flatten: true,
    })

    async function evaluate<T>(expression: string) {
      const response = await cdp.send<{ result: { value: T }; exceptionDetails?: unknown }>(
        'Runtime.evaluate',
        { expression, returnByValue: true, awaitPromise: true },
        sessionId,
      )

      if (response.exceptionDetails) throw new Error('Browser video encoding failed.')

      return response.result.value
    }
    const mime = await evaluate<string>(setup)
    let active = page
    let timer: ReturnType<typeof setTimeout> | undefined
    let work = Promise.resolve()
    let finished: Promise<number> | undefined
    let lastAction = Date.now()
    const start = lastAction
    let truncated = false
    let ended = false
    let previous: string | undefined
    let dirty = false
    let clearOnSwitch = false
    let epoch = 0
    const tick = async (force = false) => {
      if (clearOnSwitch) {
        clearOnSwitch = false
        await evaluate<void>('draw(null)')
      }
      const source = active
      const version = epoch
      const frame = await source.replayFrame(force).catch(() => undefined)
      if (ended || version !== epoch) return
      if (!force && frame?.image === previous) return
      const bytes = await evaluate<number>('draw(' + JSON.stringify(frame?.image ?? null) + ')')
      previous = frame?.image
      if (bytes >= 48 * 1024 * 1024) truncated = true
    }
    function detach() {
      if (active.replay === sink) active.replay = undefined
      active.releaseCast()
    }
    function finish() {
      if (!finished) {
        clearTimeout(timer)
        detach()
        finished = work.then(async () => {
          await tick(true)
          await new Promise((resolve) => setTimeout(resolve, 140))
          return evaluate<number>('finish()')
        })
        void finished.catch(() => dispose())
      }
      return finished
    }
    function loop() {
      timer = undefined
      dirty = false
      if (ended || finished) return
      if (truncated || Date.now() - start > 600000 || Date.now() - lastAction > 60000) {
        truncated = true
        void finish()
        return
      }
      const began = performance.now()
      work = tick()
      void work.then(
        () => {
          if (!finished && !ended)
            timer = setTimeout(loop, dirty ? Math.max(0, 33 - (performance.now() - began)) : 480)
        },
        () => {
          truncated = true
          void finish()
        },
      )
    }
    const sink: NonNullable<ProjectPage['replay']> = {
      changed() {
        if (ended || finished || dirty) return
        dirty = true
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = setTimeout(loop, 33)
        }
      },
      async cursor(point) {
        if (ended || finished) return
        await Promise.race([
          evaluate('cursor(' + JSON.stringify(point) + ')').catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 300)),
        ])
      },
    }
    active.replay = sink
    loop()
    return {
      run,
      mime,
      get active() {
        return active
      },
      get truncated() {
        return truncated
      },
      finish,
      focus(next: ProjectPage) {
        if (finished || ended) return
        if (active !== next) {
          detach()
          epoch++
          active = next
          active.replay = sink
          previous = undefined
          clearOnSwitch = true
        }
        lastAction = Date.now()
        sink.changed()
      },
      async upload(url: string) {
        const bytes = await finish()

        if (!bytes || bytes > 64 * 1024 * 1024) throw new Error('Recording unavailable.')
        async function* chunks() {
          for (let offset = 0; offset < bytes; offset += 262144)
            yield Buffer.from(await evaluate<string>('read(' + String(offset) + ')'), 'base64')
        }
        const init = {
          method: 'PUT',
          headers: { 'Content-Type': mime, 'Content-Length': String(bytes) },
          body: chunks(),
          duplex: 'half',
          redirect: 'error',
          signal: AbortSignal.timeout(95000),
        }
        const response = await fetch(url, init as unknown as RequestInit)

        if (!response.ok) throw new Error('Replay upload failed.')
      },
      close() {
        ended = true
        previous = undefined
        clearTimeout(timer)
        detach()
        void dispose()
      },
    }
  } catch (error) {
    await dispose()
    throw error
  }
}
