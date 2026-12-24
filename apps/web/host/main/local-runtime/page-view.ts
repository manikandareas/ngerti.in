// What an agent reads of a page: one short line per control, then only what an action changed.
// Runs in the preview's isolated world, so the page can neither see nor replace it.

/** Sets up `globalThis.ngertiin` once per document. */
const SETUP = String.raw`if(!globalThis.ngertiin){
  const CONTROLS='a[href],button,input:not([type=hidden]),select,textarea,summary,[contenteditable=""],[contenteditable=true],[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[role=radio],[role=combobox],[role=textbox],[tabindex]:not([tabindex="-1"])'
  const HEADINGS='h1,h2,h3,[role=alert],[role=status],[role=dialog],dialog[open]'
  const ROLES={a:'link',summary:'button',textarea:'textbox'}
  const ids=new WeakMap(),refs=new Map()
  let last=0,before=new Map(),beforeText=new Set(),mutated=performance.now()
  const clean=(s,max)=>(s||'').replace(/\s+/g,' ').trim().slice(0,max)
  const visible=el=>{
    const r=el.getBoundingClientRect()
    return r.width>0&&r.height>0&&el.checkVisibility({visibilityProperty:true})&&!el.closest('[aria-hidden="true"],[inert]')
  }
  const pageText=()=>document.body?.innerText||''
  const textLines=()=>new Set(pageText().split('\n').map(s=>clean(s,400)).filter(Boolean))
  const roleOf=el=>{
    const tag=el.tagName.toLowerCase(),type=el.type||''
    if(el.getAttribute('role'))return el.getAttribute('role')
    if(tag!=='input')return ROLES[tag]||(el.isContentEditable?'textbox':tag)
    return /^(checkbox|radio)$/.test(type)?type:/^(submit|button|reset|image)$/.test(type)?'button':'textbox'
  }
  const nameOf=(el,role)=>{
    const labelled=(el.getAttribute('aria-labelledby')||'').split(/\s+/).map(id=>id&&document.getElementById(id)?.innerText).join(' ')
    const own=el.matches('select,[contenteditable=""],[contenteditable=true]')?'':el.innerText
    return clean(el.getAttribute('aria-label')||clean(labelled)||el.labels?.[0]?.innerText||own||el.placeholder||el.title||el.querySelector('img[alt]')?.alt||(role==='button'?el.value||el.alt:''),80)
  }
  function scan(mask){
    const found=[...document.querySelectorAll(CONTROLS)].filter(visible).map(el=>{
      if(!ids.has(el)){
        const id='e'+(++last)
        ids.set(el,id)
        refs.set(id,new WeakRef(el))
      }
      const role=roleOf(el)
      return {el,id:ids.get(el),role,name:nameOf(el,role)}
    })
    const same=new Map()
    for(const {role,name} of found)same.set(role+name,(same.get(role+name)||0)+1)
    const lines=new Map()
    for(const {el,id,role,name} of found){
      let line=id+' '+role+' "'+name+'"'
      if(el.tagName==='SELECT')line+=' ="'+(mask?'…':clean(el.selectedOptions[0]?.text,80))+'" of '+[...el.options].slice(0,12).map(o=>clean(o.text,40)).join(' | ')+(el.options.length>12?' | …':'')
      else if(role==='textbox'){
        const value=el.isContentEditable?el.innerText:el.value
        if(value)line+=' ="'+(mask||el.type==='password'?'…':clean(value,80))+'"'
      }
      if(el.checked||el.getAttribute('aria-checked')==='true')line+=' checked'
      if(el.getAttribute('aria-selected')==='true')line+=' selected'
      if(el.getAttribute('aria-expanded'))line+=el.getAttribute('aria-expanded')==='true'?' expanded':' collapsed'
      if(el.disabled||el.getAttribute('aria-disabled')==='true')line+=' disabled'
      // "Edit" ten times over says nothing: name the row each one is in.
      if(same.get(role+name)>1){
        const row=el.closest('tr,li,article,[role=row],[role=listitem]')
        if(row)line+=' in "'+clean(row.innerText,70)+'"'
      }
      // A nameless link is the picture beside a named one.
      if(role!=='link'||name)lines.set(id,line)
    }
    return lines
  }
  const keep=lines=>{before=lines;beforeText=textLines()}
  const words=query=>query.toLowerCase().split(/\s+/).filter(Boolean)
  new MutationObserver(()=>{mutated=performance.now()}).observe(document,{subtree:true,childList:true,characterData:true})

  globalThis.ngertiin={
    /** Refs go on counting across documents, so an old page's ref never names a new page's control. */
    from:n=>{last=Math.max(last,n)},
    last:()=>last,
    quiet:()=>document.readyState!=='loading'&&performance.now()-mutated>100,
    find(target){
      if(/^e\d+$/.test(target)){
        const el=refs.get(target)?.deref()
        return el?.isConnected?el:null
      }
      try{return document.querySelector(target)}catch{return null}
    },
    /** The controls of the page, or those whose line has every word of the query. */
    page(query,mask){
      const lines=scan(mask),all=[...lines.values()]
      keep(lines)
      const wanted=words(query)
      const hits=wanted.length?all.filter(l=>wanted.every(w=>l.toLowerCase().includes(w))):all
      // On long pages links crowd out the controls and menus crowd out the content, so both get a share.
      const links=hits.filter(l=>/^e\d+ link /.test(l))
      const menu=l=>!!refs.get(l.split(' ')[0])?.deref()?.closest('nav,header,footer,aside,[role=navigation]')
      const listed=new Set(links.length>25&&!wanted.length?[...links.filter(l=>!menu(l)),...links.filter(menu)].slice(0,25):links)
      const shown=hits.filter(l=>!/^e\d+ link /.test(l)||listed.has(l)).slice(0,50)
      const heads=wanted.length?[]:[...document.querySelectorAll(HEADINGS)].filter(el=>visible(el)&&!el.querySelector('a[href]')).slice(0,10)
        .map(el=>[(el.getAttribute('role')||el.tagName).toLowerCase(),clean(el.innerText,120)]).filter(([,s])=>s).map(([tag,s])=>tag+' "'+s+'"')
      return [clean(document.title,120)+' | '+location.href,...heads,...shown,
        ...(hits.length>shown.length?['+'+(hits.length-shown.length)+' more controls: snapshot with query finds them']:[]),
        ...(wanted.length?[hits.length+' of '+all.length+' controls match']:['text: '+pageText().length+' characters, see read'])].join('\n')
    },
    /** What differs from the last page or change the agent was shown. */
    changes(mask){
      const lines=scan(mask),out=[]
      for(const [id,line] of lines)if(before.get(id)!==line)out.push((before.has(id)?'~ ':'+ ')+line)
      const gone=[...before].filter(([id])=>!lines.has(id)).map(([,line])=>'- '+line)
      const known=[...lines.values()].join('\n')
      const text=[...textLines()].filter(s=>!beforeText.has(s)&&!known.includes('"'+s.slice(0,80)+'"'))
      keep(lines)
      const shown=out.slice(0,30)
      if(out.length>30)shown.push('+'+(out.length-30)+' more changed controls: snapshot with query finds them')
      shown.push(...gone.slice(0,5),...(gone.length>5?['- '+(gone.length-5)+' more controls gone']:[]))
      if(text.length)shown.push('new text: '+text.join(' / ').slice(0,800))
      return shown.join('\n')||'no visible change'
    },
    /** All of a short page's text, or a window around each line that best matches the query. */
    read(query){
      const text=pageText(),wanted=words(query).filter(w=>w.length>2)
      if(!wanted.length)return text.length>6000?text.slice(0,6000)+'\n+'+(text.length-6000)+' more characters: read with query finds them':text
      const found=text.split(/\n+/).map((line,at)=>{
        const low=line.toLowerCase(),hits=wanted.filter(w=>low.includes(w))
        const first=Math.max(0,Math.min(...hits.map(w=>low.indexOf(w)))-150)
        return {at,score:hits.length,part:hits.length?line.slice(first,first+450):''}
      }).filter(o=>o.score).sort((a,b)=>b.score-a.score||a.at-b.at)
      const parts=[...new Set(found.map(o=>o.part.trim()))]
      return [...parts.slice(0,5),...(parts.length>5?['+'+(parts.length-5)+' more matches, use more words']:[])].join('\n---\n')||'No match. Try other words, or read without query.'
    },
    /** Whether what a wait is for showed, or else whether the page has answered otherwise and is not still loading. */
    awaited(target,text){
      const fresh=[...textLines()].filter(s=>!beforeText.has(s))
      const el=target?this.find(target):null
      return {
        seen:target?!!el&&visible(el):pageText().includes(text),
        changed:fresh.length>0&&!fresh.some(s=>/(\.\.\.|…)$/.test(s))&&!document.querySelector('[aria-busy=true],[role=progressbar]'),
        still:performance.now()-mutated,
      }
    },
    focus(target){
      const el=this.find(target)
      if(!el)return {error:'not on the page now, take a snapshot'}
      el.focus()
      return {}
    },
    /** Scrolls a control into view and says where to point, or why it cannot be used. */
    aim(target,act){
      const el=this.find(target)
      if(!el)return {error:'not on the page now, take a snapshot'}
      if(act&&(el.disabled||el.getAttribute('aria-disabled')==='true'))return {error:'disabled'}
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
      const r=el.getBoundingClientRect()
      const x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2)
      const y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2)
      const top=document.elementFromPoint(x,y)
      if(!el.contains(top)&&![...el.labels||[]].some(l=>l.contains(top)))return {error:'covered by another element or not visible'}
      this.target=el
      return {x,y}
    },
    aimed(x,y){
      const top=document.elementFromPoint(x,y)
      return !!this.target&&(this.target.contains(top)||[...this.target.labels||[]].some(l=>l.contains(top)))
    },
    /** Selects a field's whole content so typing replaces it; sets fields that take no typed text. */
    edit(target,value){
      const el=this.find(target)
      if(!el)return {error:'not on the page now, take a snapshot'}
      if(el.disabled||el.readOnly)return {error:'not editable'}
      if(el.isContentEditable){
        el.focus()
        getSelection().selectAllChildren(el)
        return {}
      }
      if(!/^(INPUT|TEXTAREA)$/.test(el.tagName)||/^(checkbox|radio|button|submit|reset|file|image)$/.test(el.type))return {error:'not a text field'}
      el.focus()
      if(/^(date|time|month|week|datetime-local|color|range)$/.test(el.type)){
        el.value=value
        for(const name of ['input','change'])el.dispatchEvent(new Event(name,{bubbles:true}))
        return el.value===value?{done:true}:{error:'the field refused this value'}
      }
      el.select()
      return {old:el.value}
    },
    typed(target,value,old){
      const el=this.find(target)
      return !el||el.isContentEditable||el.value===value||el.value!==old
    },
    choose(target,value){
      const el=this.find(target)
      if(!(el instanceof HTMLSelectElement))return {error:el?'not a select':'not on the page now, take a snapshot'}
      const option=[...el.options].find(o=>o.value===value)||[...el.options].find(o=>clean(o.text)===clean(value))
      if(el.disabled||!option||option.disabled)return {error:option?'disabled':'no such option'}
      el.value=option.value
      for(const name of ['input','change'])el.dispatchEvent(new Event(name,{bubbles:true}))
      return {}
    },
    box(target){
      const el=this.find(target)
      if(!el||!visible(el))return null
      el.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
      const r=el.getBoundingClientRect()
      return {x:r.left+scrollX,y:r.top+scrollY,width:r.width,height:r.height}
    },
  }
}`

/** An expression calling one of the functions above, with arguments passed as data. */
export function view(from: number, method: string, ...args: unknown[]): string {
  return `(()=>{${SETUP}
ngertiin.from(${String(from)})
const value=ngertiin.${method}(${args.map((arg) => JSON.stringify(arg) ?? 'undefined').join(',')})
return {value,last:ngertiin.last()}})()`
}
