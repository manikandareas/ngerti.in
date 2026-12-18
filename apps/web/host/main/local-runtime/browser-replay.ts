// The encoder lives in a separate, empty Chromium context. No recorder scripts
// or media are exposed to the page under test, and no desktop audio is captured.
import type { Cdp } from './cli-chromium.ts'
import type { ProjectPage } from './project-page.ts'

const setup = `(() => {
 const canvas=document.createElement('canvas')
 canvas.width=1280
 canvas.height=800
 const ctx=canvas.getContext('2d',{alpha:false})
 const stream=canvas.captureStream(0)
 const track=stream.getVideoTracks()[0]
 const mimeType=['video/mp4;codecs=avc1.42001f','video/webm;codecs=vp8'].find(m=>MediaRecorder.isTypeSupported(m))
 if(!mimeType)throw Error('No supported video codec')
 const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:1600000})
 const parts=[]
 let size=0,frames=0
 recorder.ondataavailable=e=>{parts.push(e.data);size+=e.data.size}
 const done=new Promise((resolve,reject)=>{
   recorder.onstop=()=>{track.stop();window.video=new Blob(parts,{type:mimeType});resolve(video.size)}
   recorder.onerror=()=>reject(Error('Encoding failed'))
 })
 let img
 window.draw=async (src,pointer)=>{
   if(src===null)img=undefined
   else if(src!==false){
     img=new Image()
     img.src='data:image/jpeg;base64,'+src
     await img.decode()
   }
   if(img){
     ctx.drawImage(img,0,0,1280,800)
     if(pointer){
       ctx.save()
       ctx.translate(pointer.x*1280/1440,pointer.y*800/900)
       if(pointer.click){ctx.fillStyle='rgba(255,122,32,0.42)';ctx.beginPath();ctx.arc(0,0,18,0,Math.PI*2);ctx.fill()}
       const arrow=new Path2D('M0 0 L2 24 L8 18 L13 28 L18 25 L13 15 L22 14 Z')
       ctx.lineWidth=3;ctx.strokeStyle='white';ctx.stroke(arrow);ctx.fillStyle='#f97316';ctx.fill(arrow);ctx.restore()
     }
     frames++
   }else{
     ctx.fillStyle='#181818';ctx.fillRect(0,0,1280,800)
     ctx.fillStyle='#ddd';ctx.font='24px system-ui';ctx.textAlign='center';ctx.fillText('Recording paused',640,400)
   }
   track.requestFrame()
   return size
 }
 window.finish=async()=>{recorder.stop();const bytes=await done;return frames?bytes:0}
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
    let unchanged = 0
    let work = Promise.resolve()
    let finished: Promise<number> | undefined
    let lastAction = Date.now()
    const start = lastAction
    let truncated = false
    let ended = false
    let previous: string | undefined
    let pointer = ''
    const tick = async (force = false) => {
      const source = active
      const frame = await source.replayFrame().catch(() => undefined)

      if (ended || source !== active) return
      const pos = JSON.stringify(frame?.pointer ?? null)

      const same = frame?.image === previous
      if (!force && same && pointer === pos) {
        unchanged++
        return
      }
      unchanged = 0
      // A pointer-only update reuses the decoded image. A private frame always
      // clears it. Commit only after the encoder acknowledges the draw.
      const src = !frame?.image ? null : same ? false : frame.image
      const bytes = await evaluate<number>('draw(' + JSON.stringify(src) + ',' + pos + ')')
      previous = frame?.image
      pointer = pos

      if (bytes >= 48 * 1024 * 1024) truncated = true
    }

    function finish() {
      if (!finished) {
        clearTimeout(timer)
        active.recording = false
        finished = work.then(async () => {
          await tick(true)
          // Give the last manual frame time to reach the encoder.
          await new Promise((resolve) => setTimeout(resolve, 140))

          return evaluate<number>('finish()')
        })
        void finished.catch(() => dispose())
      }

      return finished
    }
    function loop() {
      timer = undefined
      if (ended || finished) return
      if (truncated || Date.now() - start > 600000 || Date.now() - lastAction > 60000) {
        truncated = true
        void finish()

        return
      }
      work = tick()
      void work.then(
        () => {
          if (!finished && !ended)
            timer = setTimeout(
              loop,
              Date.now() - lastAction >= 2000 ? 480 : unchanged >= 5 ? 240 : 85,
            )
        },
        () => {
          truncated = true
          void finish()
        },
      )
    }
    active.recording = true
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
        active.recording = false
        active = next
        active.recording = true
        lastAction = Date.now()
        unchanged = 0
        if (timer !== undefined) {
          clearTimeout(timer)
          timer = setTimeout(loop, 0)
        }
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
        active.recording = false
        void dispose()
      },
    }
  } catch (error) {
    await dispose()
    throw error
  }
}
