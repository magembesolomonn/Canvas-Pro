const assert=require('node:assert/strict');

module.exports=async function checkShortcutFocus(run,selector){
  const result=await run(`(()=>{
   const target=document.querySelector(${JSON.stringify(selector)});
   target.focus({focusVisible:true});
   if(!target.matches(':focus'))return ['focus failed'];
   const label=target.querySelector('strong')||target;
   const press=key=>target.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}));
   press('Tab');
   const tab=getComputedStyle(label).textDecorationLine;
   press('Escape');
   return [tab,getComputedStyle(label).textDecorationLine,getComputedStyle(target).outlineStyle];
  })()`);
  assert.deepEqual(result,['underline','none','none'],selector);
};
