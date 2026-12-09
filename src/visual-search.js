const VisualSearch = (() => {
  const thumbnail = item => item.online?'asset://pinterest-image/'+item.id:'asset://thumb/' + encodeURIComponent(item.id) + '?v=2';
  const imageItem = item => item && !item.trash && (item.online || kind(item) === 'image');
  let current;

  async function search(item,region,signal) {
    const response=await fetch(thumbnail(item),{signal});
    if(!response.ok)throw Error('Image preview unavailable.');
    const bitmap=await createImageBitmap(await response.blob());
    try{
      const [x,y,w,h]=region||[0,0,1,1];
      const width=w*bitmap.width,height=h*bitmap.height,scale=Math.min(1,640/Math.max(width,height));
      const canvas=new OffscreenCanvas(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
      canvas.getContext('2d').drawImage(bitmap,x*bitmap.width,y*bitmap.height,width,height,0,0,canvas.width,canvas.height);
      const data=await canvas.convertToBlob({type:'image/jpeg',quality:.84});
      const bytes=new Uint8Array(await data.arrayBuffer());
      signal.throwIfAborted();
      return api.pinterest('search',bytes);
    }finally{bitmap.close();}
  }

  function open(ids) {
    current?.close();
    const items=ids.map(id=>assetById.get(id)).filter(Boolean);
    if (!items.length) return;
    stopHover();
    const dialog=el('dialog','visual-search');
    current=dialog;
    dialog.setAttribute('aria-label','Visual Search');
    const node=(parent,tag,cls,label)=>parent.appendChild(el(tag,cls,label));
    function button(parent,label,icon,action) {
      const b=node(parent,'button','',icon);
      const symbol={'×':'close','⌕':'search','←':'chevronLeft','→':'chevronRight','↓':'download'}[icon];
      if(symbol)b.replaceChildren(glyph(symbol));
      b.title=label;
      b.setAttribute('aria-label',label);
      b.onclick=action;
      return b;
    }
    const header=node(dialog,'header');
    node(header,'strong','','Pinterest Visual Search');
    button(header,'Close Visual Search','×',()=>dialog.close());
    const panes=node(dialog,'div','vs-panes');
    const rail=node(panes,'nav','vs-rail');
    rail.setAttribute('aria-label','Search images');
    const left=node(panes,'section','vs-source');
    const frame=node(left,'div','vs-frame');
    const source=node(frame,'img');
    source.draggable=false;
    const outline=node(frame,'span','vs-region');
    outline.hidden=true;
    const name=node(left,'strong','vs-name');
    const dimensions=node(left,'small','vs-dimensions');
    const hint=node(left,'small','','Drag across the image to search an area.');
    const reset=button(left,'Search the whole image','Reset area',()=>activate(active));
    const right=node(panes,'section','vs-results');
    right.setAttribute('aria-label','Similar images on Pinterest');
    const status=node(right,'p');
    status.setAttribute('role','status');
    const grid=node(right,'div','vs-grid');
    const detail=node(dialog,'dialog','vs-detail');
    detail.setAttribute('aria-label','Result preview');
    const preview=node(detail,'img');
    const caption=node(detail,'p');
    const toolbar=node(detail,'div','vs-tools');
    let active, results=[], index=0, controller, start, crop, moving;
    function save(item) {
      safe(async()=>{
        await importing(()=>api.pinterest('save',item.id));

      });
    }
    function pivot(item) {
      if(detail.open) detail.close();
      if(!items.some(i=>i.id===item.id)) add(item);
      activate(item);
    }
    function add(item) {
      if(!items.includes(item)) items.push(item);
      const tab=button(rail,item.name,'',()=>activate(item));
      tab.dataset.id=item.id;
      if(imageItem(item)){const image=node(tab,'img');image.loading='lazy';image.alt='';image.src=thumbnail(item);}
      else tab.textContent=item.ext||'File';

    }
    items.forEach(add);

    function show(i) {
      index=(i+results.length)%results.length;
      const item=results[index];
      caption.textContent=item.name;
      preview.alt=item.name;
      preview.onerror=()=>{
        preview.onerror=null;
        preview.src=thumbnail(item);
        caption.textContent=item.name+' · Full preview unavailable';
      };
      preview.src=thumbnail(item)+'?detail';
      if(!detail.open) detail.showModal();
    }
    button(toolbar,'Import image','↓',()=>save(results[index]));
    button(toolbar,'Find similar','⌕',()=>pivot(results[index]));
    button(toolbar,'Previous result','←',()=>show(index-1));
    button(toolbar,'Next result','→',()=>show(index+1));
    button(toolbar,'Close preview','×',()=>detail.close());
    detail.onclose=()=>{preview.onerror=null;preview.removeAttribute('src');};
    async function activate(item,region) {
      controller?.abort();
      controller=new AbortController();
      const {signal}=controller;
      active=item;
      crop=region;
      start=null;
      name.textContent=item.name;
      dimensions.textContent=item.width&&item.height?item.width+' × '+item.height:'';
      for(const tab of rail.children)tab.setAttribute('aria-current',String(tab.dataset.id===item.id));
      grid.replaceChildren();
      results=[];
      reset.hidden=!region;
      outline.hidden=!region;
      source.hidden=!imageItem(item);
      hint.hidden=source.hidden;
      if(source.hidden){source.removeAttribute('src');status.textContent='Choose an image to search.';return;}
      source.alt=item.name;
      source.src=thumbnail(item);
      status.textContent='Searching Pinterest…';
      try {
        const matches=await search(item,region,signal);
        if(signal.aborted)return;
        results=matches;
        status.textContent=matches.length?'':'No new Pinterest matches for this image.';
        matches.forEach((match,i)=>{
          const card=node(grid,'article');
          const openButton=button(card,'Preview '+match.name,'',()=>show(i));
          const tile=node(openButton,'img');
          if(match.width>0&&match.height>0)tile.style.aspectRatio=match.width+'/'+match.height;
          tile.loading='lazy';tile.decoding='async';tile.alt=match.name;tile.src=thumbnail(match);
          const actions=node(card,'div','vs-actions');
          button(actions,'Import image','Save',()=>save(match));
          button(actions,'Find similar','⌕',()=>pivot(match));
        });
      } catch(error) {
        if(!signal.aborted){status.textContent='Search unavailable. '+error.message;}
      }
    }
    function point(e) {
      const rect=source.getBoundingClientRect();
      const clamp=v=>Math.max(0,Math.min(1,v));
      return [clamp((e.clientX-rect.left)/rect.width),clamp((e.clientY-rect.top)/rect.height)];
    }
    function draw(end) {
      const rect=moving ? [Math.max(0,Math.min(1-crop[2],crop[0]+end[0]-start[0])),Math.max(0,Math.min(1-crop[3],crop[1]+end[1]-start[1])),crop[2],crop[3]] : [Math.min(start[0],end[0]),Math.min(start[1],end[1]),Math.abs(start[0]-end[0]),Math.abs(start[1]-end[1])];
      ['left','top','width','height'].forEach((key,i)=>outline.style[key]=rect[i]*100+'%');
      outline.hidden=false;
      return rect;
    }
    source.onpointerdown=e=>{if(e.button===0&&source.naturalWidth){start=point(e);moving=crop && start[0]>crop[0] && start[0]<crop[0]+crop[2] && start[1]>crop[1] && start[1]<crop[1]+crop[3];source.setPointerCapture(e.pointerId);}};
    source.onpointermove=e=>{if(start)draw(point(e));};
    source.onpointercancel=()=>{if(start)activate(active);};
    source.onpointerup=e=>{
      if(!start)return;
      const rect=draw(point(e));
      activate(active,rect[2]>.015&&rect[3]>.015?rect:null);
    };
    function key(e) {
      if(!dialog.open)return;
      if(detail.open&&['ArrowLeft','ArrowRight'].includes(e.key)){
        e.preventDefault();show(index+(e.key==='ArrowLeft'?-1:1));
      } else if(e.key==='Escape'){
        e.preventDefault();(detail.open?detail:dialog).close();
      } else if(!detail.open&&e.code==='Space'&&results.length&&!e.target.closest('button,select')){
        e.preventDefault();show(0);
      }
      e.stopPropagation();
    }
    window.addEventListener('keydown',key,true);
    dialog.onclose=e=>{
      if(e.target!==dialog)return;
      controller?.abort();
      window.removeEventListener('keydown',key,true);
      dialog.remove();
      if(current===dialog)current=null;
    };
    document.body.append(dialog);
    dialog.showModal();
    activate(items.find(imageItem)||items[0]);
  }
  return {open};
})();
