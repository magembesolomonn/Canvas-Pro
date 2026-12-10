function displayTemplate(display,dispatch){
 const names=display?.fileNames===true,dimensions=display?.dimensions===true;
 const send=(action,value)=>()=>dispatch({action,value});
 return [
  {id:'show-file-names',label:'Show file names',type:'checkbox',checked:names,click:send('show-file-names',!names)},
  {id:'show-dimensions',label:'Show dimensions',type:'checkbox',checked:dimensions,click:send('show-dimensions',!dimensions)}
 ];
}
function contextTemplate({assets,folders=[],canvases=[],currentCollection=null,platform='darwin',paths=[],display},dispatch){
 const ids=assets.map(a=>a.id),many=ids.length>1,trashed=assets.every(a=>a.trash),send=(action,extra={})=>()=>dispatch({action,ids,...extra});const tagNames=[...new Set(assets.flatMap(a=>a.tags||[]))].sort();
 const menu=[{label:many?`${ids.length} files selected`:assets[0].name.slice(0,80),enabled:false},{type:'separator'},{id:'preview',label:many?'Preview Selection':'Preview',click:send('preview')}];
 if(display)menu.push({type:'separator'},...displayTemplate(display,dispatch),{type:'separator'});
 if(!trashed)menu.push({id:"visual-search",label:"Visual Search",click:send("visual-search")});
 if(!many)menu.push({id:'similar',label:'Find Similar',click:send('similar')},{id:'open',label:'Open with Default App',click:send('open')});
 if(!many&&paths.length===1&&['darwin','win32'].includes(platform))menu.push({id:'open-with',label:'Open With…',click:send('open-with')});
  menu.push({id:'rename',label:many?'Rename '+ids.length+' files…':'Rename…',click:send(many?'rename-many':'rename')});
 if(!trashed){menu.push({id:'canvas',label:'Add to Canvas',submenu:[...canvases.map(board=>({label:board.name,click:send('canvas-add',{boardId:board.id})})),...(canvases.length?[{type:'separator'}]:[]),{label:'New Canvas…',click:send('canvas-new')}]});menu.push({id:'favorite',label:assets.every(a=>a.favorite)?'Remove from Favourites':'Add to Favourites',click:send('favorite',{favorite:!assets.every(a=>a.favorite)})});menu.push({type:'separator'},{id:'tags',label:'Add Tags…',click:send('tags')},...(tagNames.length?[{id:'remove-tags',label:'Remove Tag',submenu:tagNames.map(tag=>({label:tag,click:send('remove-tags',{tag})}))}]:[]),{id:'collection',label:'Add to Collection',submenu:[...folders.map(folder=>({label:folder,type:'checkbox',checked:assets.every(a=>a.folders.includes(folder)),click:send('collection',{folder})})),...(folders.length?[{type:'separator'}]:[]),{label:'New Collection…',click:send('new-collection')}]});const memberships=[...new Set(assets.flatMap(a=>a.folders))];if(memberships.length)menu.push({id:'remove-collection',label:'Remove from Collection',submenu:memberships.map(folder=>({label:folder+(folder===currentCollection?' (current)':''),click:send('remove-collection',{folder})}))});}
 menu.push({type:'separator'},{id:'copy',label:many?'Copy Files':'Copy File',click:send('copy')},{id:'export',label:many?'Export Copies…':'Export Copy…',click:send('export')});
 if(platform==='win32'&&paths.length===assets.length)menu.push({id:'share',label:'Share…',click:send('share')});
 if(platform==='darwin'&&paths.length===assets.length)menu.push({id:'share',label:'Share',role:'shareMenu',sharingItem:{filePaths:paths}});
 if(!many){menu.push({id:'reveal',label:platform==='win32'?'Show in File Explorer':'Show in Finder',click:send('reveal')},{id:'copy-path',label:'Copy Path',click:send('copy-path')});if(/^https?:\/\//i.test(assets[0].url||''))menu.push({id:'source',label:'Open Source in Browser',click:send('source')},{id:'copy-source',label:'Copy Source URL',click:send('copy-source')});}
 menu.push({type:'separator'});if(trashed)menu.push(...(assets.every(a=>a.missing)?[{label:platform==='win32'?'Original Missing in File Explorer':'Original Missing in Finder',enabled:false}]:[{id:'restore',label:many?'Restore Files':'Restore File',click:send('restore')}]),{id:'delete-permanently',label:'Delete Permanently…',click:send('delete-permanently')});else menu.push({id:'trash',label:'Move to Trash',click:send('trash')});
 return menu;
}
module.exports={contextTemplate,displayTemplate};
