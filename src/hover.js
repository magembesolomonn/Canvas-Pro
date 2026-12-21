(() => {
  const groupSelector = '.player-controls,.floating-card,.canvas-dock,.canvas-history,.canvas-zoom,.canvas-actions,.preview-bottom,.library-header,.sidebar,.inspector,.web-bookmark-toolbar,.layout-menu,.command-grid,.command-palette,.vs-actions,.color-palette,.canvas-viewport,.vs-rail,.tag-chips';
  let active, pending, group, timer, pressed, tip;
  const warmUntil = new WeakMap();
  const hover = matchMedia('(hover: hover)');
  const groupOf = node => node?.closest(groupSelector) || node;
  const labelOf = node => node?.getAttribute('data-hover-label');
  function register(node) {
    if (!node.matches?.('[title]') || ['IFRAME','FRAME','HTML'].includes(node.tagName)) return;
    const label = node.getAttribute('title');
    node.setAttribute('data-hover-label',label);
    node.removeAttribute('title');
    if (!node.matches('button,input,select,textarea,a,[tabindex],[role=option],label') && label) node.tabIndex = 0;
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    register(root);
    root.querySelectorAll('[title]').forEach(register);
  }
  function unlinkTooltip() {
    if (!active) return;
    const ids = (active.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tip.id);
    if (ids.length) active.setAttribute('aria-describedby',ids.join(' '));
    else active.removeAttribute('aria-describedby');
  }
  function hide(keepGroup = false) {
    clearTimeout(timer);
    pending = null;
    unlinkTooltip();
    active = null;
    tip?.classList.remove('visible');
    tip?.hidePopover();
    if (!keepGroup) { if(group)warmUntil.delete(group); group = null; }
  }
  function show(node) {
    if (!node.isConnected || !labelOf(node) || node === pressed) return;
    if (active !== node) unlinkTooltip();
    if (!tip) {
      tip = document.createElement('div');
      tip.id = 'canvas-hover-label';
      tip.setAttribute('role','tooltip');
      tip.setAttribute('popover','manual');
      document.body.append(tip);
    }
    if (!tip.matches(':popover-open')) tip.showPopover();
    tip.textContent = labelOf(node);
    const rect = node.getBoundingClientRect(), size = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(innerWidth-size.width-8,rect.left+(rect.width-size.width)/2))+'px';
    tip.style.top = (rect.bottom+size.height+8 <= innerHeight ? rect.bottom+6 : Math.max(8,rect.top-size.height-6))+'px';
    const ids = new Set((node.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    ids.add(tip.id);
    node.setAttribute('aria-describedby',[...ids].join(' '));
    active = node;
    group = groupOf(node);
    tip.classList.add('visible');
  }
  function eligible(node) {
    if (!node || !labelOf(node)) return false;
    if (node.matches('.sidebar nav button')) { const text=node.querySelector('span'); return !!text && (text.scrollWidth > text.clientWidth || labelOf(node)!==text.textContent); }
    if (node.matches('.board-node.selected')) return false;
    if (node.matches('.inspector-source-url')) return node.scrollWidth > node.clientWidth && document.activeElement!==node;
    if (node.matches('.audio-stage h2,.duplicate-name')) return node.scrollWidth > node.clientWidth;
    return true;
  }
  function target(event) {
    const native=event.target.closest?.('[title]');
    if(native)register(native);
    const node = event.target.closest?.('[data-hover-label]');
    return eligible(node) ? node : null;
  }
  function delay(node) {
    if (node.matches('.card')) return 900;
    if (node.matches('#canvas-library,.command-card,.import-entry,.health-issue,.panel-resizer,.link-visual,.inspector-source-url')) return 700;
    return 500;
  }
  function enter(node, immediate = false) {
    clearTimeout(timer);
    pending = node;
    if (!node || node === pressed) return;
    const nextGroup = groupOf(node);
    const warm = (group === nextGroup && active) || performance.now() < (warmUntil.get(nextGroup)||0);
    if (active && group !== nextGroup) { hide(); pending=node; }
    if (immediate) timer = setTimeout(() => show(node),0);
    else if (warm) show(node);
    else timer = setTimeout(() => show(node),delay(node));
  }
  document.addEventListener('pointerover',event => {
    if (event.pointerType === 'touch' || !hover.matches) return;
    const node=target(event);
    if (node && node !== target({target:event.relatedTarget || document.body})) enter(node);
  });
  document.addEventListener('pointerout',event => {
    const node=target(event);
    if (node && node.contains(event.relatedTarget) && target({target:event.relatedTarget})===node) return;
    if (pressed && !pressed.contains(event.relatedTarget)) pressed=null;
    if (pending && !pending.contains(event.relatedTarget)) { clearTimeout(timer); pending=null; }
    if (group && !group.contains(event.relatedTarget)) {
      const previousGroup=group;
      const grace=active?.matches('.card,.inspector-source-url,#canvas-library,.panel-resizer')?0:400;
      hide(true);
      warmUntil.set(previousGroup,performance.now()+grace);
      group=null;
    }
  });
  document.addEventListener('focusin',event => { const node=target(event); if (node && node.matches(':focus-visible')) enter(node,true); });
  document.addEventListener('focusout',event => { if(active===event.target || pending===event.target) hide(); });
  document.addEventListener('pointerdown',event => {
    hide();
    pressed=target(event);
    if(event.pointerType==='touch' && pressed) {
      const node=pressed;
      timer=setTimeout(()=>{pressed=null;show(node);},500);
    }
  },true);
  document.addEventListener('pointerup',event=>{ if(event.pointerType==='touch'){clearTimeout(timer);pressed=null;} },true);
  document.addEventListener('pointercancel',()=>{pressed=null;hide();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'||(['Enter',' '].includes(event.key)&&active===target(event)))hide();});
  window.addEventListener('blur',()=>hide());
  document.addEventListener('scroll',()=>hide(),true);
  document.querySelectorAll('#canvas-zoom-in,#canvas-zoom-out').forEach(node=>{node.title=node.getAttribute('aria-label');});
  scan(document.body);
  new MutationObserver(records=>{
    for(const record of records) {
      if(record.type==='attributes') register(record.target);
      else record.addedNodes.forEach(scan);
    }
    if(active && (!active.isConnected || !labelOf(active))) hide();
    if(active && labelOf(active)!==tip?.textContent) show(active);
  }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['title','data-hover-label']});
  const samples=[];
  document.addEventListener('pointermove',event=>{
    const now=performance.now();
    samples.push({x:event.clientX,y:event.clientY,time:now});
    while(samples.length>1 && now-samples[0].time>90) samples.shift();
  },true);
  function speed() {
    const now=performance.now(), first=samples[0], last=samples.at(-1);
    if(!first||!last||now-last.time>90)return 0;
    let distance=0;
    for(let index=1;index<samples.length;index++)distance+=Math.hypot(samples[index].x-samples[index-1].x,samples[index].y-samples[index-1].y);
    return distance/Math.max(1,now-first.time);
  }
  window.HoverPreview = function(open,close) {
    let current=null, candidate=null, opening, closing, slowSince=0;
    function cancel() { clearTimeout(opening); clearTimeout(closing); candidate=null; current=null; }
    function activate(node) {
      if (!node.isConnected || candidate!==node) return;
      current=node;
      candidate=null;
      open(node);
    }
    function enter(node) {
      clearTimeout(closing); clearTimeout(opening);
      if(current===node){candidate=null;return;}
      candidate=node; slowSince=0;
      if(!current) opening=setTimeout(()=>activate(node),900);
      else {
        const wait=()=>{
          if(candidate!==node || !node.isConnected)return;
          const now=performance.now();
          if(speed()>.1)slowSince=0;
          else { if(!slowSince)slowSince=now; if(now-slowSince>=60){activate(node);return;} }
          opening=setTimeout(wait,20);
        };
        wait();
      }
    }
    function leave(node) {
      if(candidate===node){clearTimeout(opening);candidate=null;}
      if(current) {
        clearTimeout(closing);
        closing=setTimeout(()=>{current=null;close();},400);
      }
    }
    function dismiss(){cancel();close();}
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&(current||candidate)){const trigger=current;dismiss();if(trigger?.isConnected&&trigger.contains(document.activeElement))trigger.querySelector('button')?.focus({preventScroll:true});}});
    document.addEventListener('pointerdown',event=>{if(current&&!current.contains(event.target))dismiss();},true);
    return {enter,leave,cancel,dismiss,get current(){return current;},get candidate(){return candidate;}};
  };
})();
