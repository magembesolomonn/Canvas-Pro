const assert=require('node:assert/strict');

module.exports=async function checkCompactLayout(run){
 const results=await run(`(()=>{
  const file=visible.find(a=>a.ext==='png'),other=visible.find(a=>a!==file);
  const original=file.tags,box=$('#inspector'),previous=box.style.cssText;
  const light=document.body.classList.contains('light-mode'),direction=box.dir;
  const errors=[];
  try{
   file.tags=['One','Two','Three','Four','Five','Six'];
   select(file.id);
   renderInspector();
   if($('.tag-overflow')?.textContent!=='+2'||$('.file-tags').children[4].checkVisibility())errors.push('overflow');
   $('.tag-overflow').click();
   if(!$('.file-tags').children[5].checkVisibility())errors.push('expand');
   for(const [width,columns] of [[218,1],[274,2],[410,3]]){
    box.style.width=width+'px';
    for(const dir of ['ltr','rtl']){
     box.dir=dir;
     document.body.classList.toggle('light-mode',dir==='rtl');
     const props=$('#inspector .properties'),rect=props.getBoundingClientRect();
     const cells=[...props.children].map(cell=>cell.getBoundingClientRect());
     const count=cells.filter(cell=>cell.top===cells[0].top).length;
     if(count!==columns||props.scrollWidth>props.clientWidth+1)errors.push([width,dir,count,rect.width]);
     if(columns>1&&(cells[0].left<cells[1].left)!==(dir==='ltr'))errors.push('direction');
    }
   }
   box.style.cssText=previous;
   box.dir=direction;
   select(other.id,{metaKey:true});
   renderInspector();
   const more=$('.selection-more'),menu=$('.selection-menu');
   more.click();
   const rect=menu.getBoundingClientRect();
   if(!menu.matches(':popover-open')||rect.right>innerWidth+1||rect.left<0||rect.bottom>innerHeight+1||rect.top<0)errors.push(['menu',rect.toJSON()]);
   if(menu.querySelectorAll('button').length!==3)errors.push('actions');
   menu.hidePopover();
   return errors;
  }finally{
   file.tags=original;
   box.style.cssText=previous;
   box.dir=direction;
   document.body.classList.toggle('light-mode',light);
   select(file.id);
   renderInspector();
  }
 })()`);
 assert.deepEqual(results,[]);
 console.log('COMPACT_LAYOUT_OK');
};
