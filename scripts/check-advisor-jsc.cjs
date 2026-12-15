const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process');
const mac='/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc';
const jsc=process.env.JSC || (fs.existsSync(mac)?mac:'jsc');
const files=['mobile-v2.js','sw.js','v3-advisor.js','v3-tubelife.js','v3-shell.js',
  ...fs.readdirSync('webapp/js').filter(x=>x.endsWith('.js')).map(x=>'js/'+x)].map(x=>'webapp/'+x);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hgu-jsc-'));
const html=fs.readFileSync(process.argv[2] || 'webapp/index.html','utf8');
const pattern=/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
let i=0;
for(const m of html.matchAll(pattern)){
  const p=path.join(dir,'inline-'+(++i)+'.js');fs.writeFileSync(p,m[1]);files.push(p);
}
for(const file of files){
  try{execFileSync(jsc,['-e','new Function(read('+JSON.stringify(file)+'))'],{stdio:'inherit'});}
  catch(e){console.error('JavaScriptCore failed on',file);throw e;}
}
console.log('JavaScriptCore passed',files.length-i,'assets and',i,'inline scripts');
