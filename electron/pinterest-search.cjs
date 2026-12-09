const images=new Map();


function pinImage(value){
  try{
    const url=new URL(value);
    if(url.origin==='https://i.pinimg.com'&&!url.username&&!url.password)return url.href;
  }catch{}
}

async function search(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length>1024*1024||bytes[0]!==255||bytes[1]!==216)throw Error('Invalid search image.');
  const form=new FormData();
  form.set('image',new Blob([bytes],{type:'image/jpeg'}),'region.jpg');
  for(const [field,value] of Object.entries({x:0,y:0,w:1,h:1,add_fields:'pin.images,Pin.link,Pin.title'}))form.set(field,String(value));
  const response=await fetch('https://api.pinterest.com/v3/visual_search/extension/image/',{
    method:'PUT',redirect:'error',signal:AbortSignal.timeout(30000),body:form
  });
  if(!response.ok)throw Error('Pinterest returned '+response.status+'. Please try again later.');
  const payload=await response.json();
  if(!Array.isArray(payload.data))throw Error('Pinterest returned an unexpected response.');
  const results=[];
  for(const pin of payload.data){
    const thumb=pinImage(pin?.image_medium_url), id=String(pin?.id);
    if(!thumb||!/^\d{1,32}$/.test(id)||results.some(r=>r.id===id))continue;
    const original=pinImage(pin.images?.originals?.url)||pinImage(pin.image_large_url)||thumb;
    const page='https://www.pinterest.com/pin/'+id+'/';
    const source=/^https?:\/\//i.test(pin.link||'')?pin.link:page;
    const item={id,name:String(pin.title?.trim()||pin.description?.trim()||pin.domain||'Pinterest image').slice(0,180),original,thumb,source,page};
    images.delete(id);
    images.set(id,item);
    results.push({id,name:item.name,online:true,width:pin.image_medium_size_pixels?.width,height:pin.image_medium_size_pixels?.height});
    if(results.length>=60)break;
  }
  while(images.size>1800)images.delete(images.keys().next().value);
  return results;
}

module.exports={search,get:id=>images.get(id)};
