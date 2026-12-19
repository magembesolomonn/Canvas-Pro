function mountOfficeReader(asset) {
  const element = el('div','document-viewer');
  const body = el('article','document-reader','Loading document…');
  element.append(documentActions(asset),body);
  const controller = new AbortController();
  let worker, timeout;
  const xml = bytes => new DOMParser().parseFromString(new TextDecoder().decode(bytes),'application/xml');
  const nodes = (root,name) => [...(root?.getElementsByTagNameNS('*',name) || [])];
  const text = root => nodes(root,'t').map(node=>node.textContent).join('');

  function render(files) {
    const sheet = asset.ext==='xlsx';
    const root = sheet?'xl':'ppt';
    const start = root+'/'+(sheet?'workbook.xml':'presentation.xml');
    if(!files[start])throw Error('Missing document contents.');
    const manifest = xml(files[start]);
    const relFile = root+'/_rels/'+start.split('/').at(-1)+'.rels';
    const rels = new Map(nodes(files[relFile]&&xml(files[relFile]),'Relationship')
      .filter(item=>item.getAttribute('TargetMode')!=='External')
      .map(item=>[item.getAttribute('Id'),item.getAttribute('Target')]));
    const shared = nodes(files['xl/sharedStrings.xml']&&xml(files['xl/sharedStrings.xml']),'si').map(text);
    const pages = nodes(manifest,sheet?'sheet':'sldId').map((item,index)=>{
      const id = [...item.attributes].find(attr=>attr.localName==='id' && attr.namespaceURI?.endsWith('/relationships'))?.value;
      const target = rels.get(id);
      const path = target?.startsWith('/')?target.slice(1):root+'/'+target;
      return files[path] ? {path,title:sheet?item.getAttribute('name'):'Slide '+(index+1)} : null;
    }).filter(Boolean);
    if(!pages.length)throw Error('No readable sheets or slides.');
    const select = el('select');
    select.setAttribute('aria-label',sheet?'Worksheet':'Slide');
    for(const page of pages) select.append(el('option','',page.title));
    element.firstChild.prepend(select);
    function show() {
      const page = pages[select.selectedIndex], documentXml = xml(files[page.path]);
      body.replaceChildren(el('h2','',page.title));
      if(!sheet){
        for(const paragraph of nodes(documentXml,'p')){
          const value=text(paragraph);
          if(value)body.append(el('p','',value));
        }
        return;
      }
      const table=el('table');
      for(const row of nodes(documentXml,'row')){
        const tr=el('tr');
        let column=0;
        for(const cell of nodes(row,'c')){
          const letters=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]||'';
          const index=Array.from(letters).reduce((n,letter)=>n*26+letter.charCodeAt(0)-64,0);
          const type=cell.getAttribute('t'),value=nodes(cell,'v')[0]?.textContent||'';
          while(index>0&&column+1<index&&column<256){tr.append(el('td'));column++;}
          tr.append(el('td','',type==='s'?shared[Number(value)]||'':type==='inlineStr'?text(cell):value));
          column++;
        }
        table.append(tr);
      }
      const wide=el('div','document-wide-table');
      wide.dataset.scrollWide='';
      wide.append(table);
      body.append(wide);
    }
    select.onchange=show;
    show();
  }

  function fail() { body.textContent='This document could not be read. Open the original to view it.'; }
  (async()=>{
    if(asset.size>100*1024*1024)throw Error('Document exceeds reader limit.');
    const response=await fetch('asset://file/'+asset.id,{signal:controller.signal});
    if(!response.ok)throw Error('Document unavailable.');
    const bytes=await response.arrayBuffer();
    if(controller.signal.aborted)return;
    worker=new Worker('epub-worker.js');
    timeout=setTimeout(()=>{worker.terminate();fail();},20000);
    worker.onerror=()=>{clearTimeout(timeout);worker.terminate();fail();};
    worker.onmessage=({data})=>{
      clearTimeout(timeout);
      worker.terminate();
      if(controller.signal.aborted)return;
      try{if(data.type!=='result')throw Error(data.error);render(data.files);}catch{fail();}
    };
    worker.postMessage({bytes},[bytes]);
  })().catch(()=>{if(!controller.signal.aborted)fail();});
  return {element,dispose(){controller.abort();clearTimeout(timeout);worker?.terminate();element.remove();}};
}
