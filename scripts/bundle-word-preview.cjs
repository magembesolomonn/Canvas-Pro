const fs=require('node:fs');
const path=require('node:path');

const source=path.join(__dirname,'../node_modules');
const target=path.join(process.argv[2],'node_modules');
for(const file of ['docx-preview/dist/docx-preview.min.js','docx-preview/LICENSE','jszip/dist/jszip.min.js','jszip/LICENSE.markdown']){
  const output=path.join(target,file);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.copyFileSync(path.join(source,file),output);
}
