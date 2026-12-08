const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const manifest = require('../../chrome-extension/manifest.json');
const id = createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
  .replace(/./g, digit => String.fromCharCode(97 + parseInt(digit,16)));
fs.writeFileSync(path.join(process.argv[2],'native-host.json'),JSON.stringify({
  name:'com.canvaspro.capture', description:'Canvas Pro browser capture', path:'CanvasHost.exe',
  type:'stdio', allowed_origins:['chrome-extension://' + id + '/']
},null,2));
