import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root=process.cwd();
const output=resolve(root,'_site');
const copy=(source,destination=source)=>cpSync(resolve(root,source),resolve(output,destination),{recursive:true});

rmSync(output,{recursive:true,force:true});
mkdirSync(output,{recursive:true});

for(const file of ['index.html','styles.css','script.js','brand.css','brand.js','learning.css','mizo-prompts.js','motion.js','motion.css','looks.css','looks.js','favicon.png'])copy(file);
for(const asset of ['character.webp','portrait.webp','brand.webp','brand-film.mp4','style-datamosh.png','style-datamosh-mizoram-v2.png','style-blob-tracking-mizoram-v2.png','style-flash-light-mizoram-v2.png','style-receipt-ticket-mizoram-v2.png','style-crt-mizoram-v2.png','style-one-bit-dither-mizoram-v2.png','style-pink-phosphor-mizoram-v2.png','trendy-prompts.json','three.module.js','three.core.js','FLAQ-LICENSE.txt','THREE-LICENSE.txt'])copy(`assets/${asset}`);
for(const folder of ['prompt-packs','python-code','game','cloud','ascii-studio'])copy(folder);
for(const version of ['lab','lab-v3','lab-v4','lab-v5','lab-v6','lab-v7','lab-v8','lab-v9','lab-v10','lab-v11','lab-v12','lab-v13','lab-v14'])copy('lab',version);
copy('removespark.html');
copy('sonic-code');
copy('zoram-worlds/index.html');
console.log(`Built ${output}`);
