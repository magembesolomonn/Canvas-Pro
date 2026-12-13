const fs=require('node:fs');
const path=require('node:path');

const source=path.join(__dirname,'../node_modules');
const target=path.join(process.argv[2],'node_modules');
for(const file of ['docx-preview/dist/docx-preview.min.js','docx-preview/LICENSE','jszip/dist/jszip.min.js','jszip/LICENSE.markdown']){
  const output=path.join(target,file);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.copyFileSync(path.join(source,file),output);
}

const pdfSource=path.join(source,'pdfjs-dist');
const pdfTarget=path.join(target,'pdfjs-dist');
for(const entry of ['LICENSE','build/pdf.mjs','build/pdf.worker.min.mjs','web/pdf_viewer.css','web/pdf_viewer.mjs','web/images','cmaps','iccs','standard_fonts','wasm']){
  const output=path.join(pdfTarget,entry);
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.cpSync(path.join(pdfSource,entry),output,{recursive:true});
}
