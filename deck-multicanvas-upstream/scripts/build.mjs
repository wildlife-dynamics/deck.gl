// Build directly from two real source trees; never rewrite generated JavaScript.
import {resolve, dirname, relative, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFile,writeFile,mkdir,readdir,stat,realpath,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const [sourceArg,mode]=process.argv.slice(2);
if(!sourceArg||!['stock','candidate'].includes(mode))throw new Error('Usage: node scripts/build.mjs SOURCE_TREE stock|candidate');
const source=resolve(sourceArg);
const root=resolve(dirname(new URL(import.meta.url).pathname),'..');
const {build,version:esbuildVersion}=await import(pathToFileURL(join(source,'node_modules/esbuild/lib/main.js')));
const digest=body=>createHash('sha256').update(body).digest('hex');
const git=(...args)=>execFileSync('git',['-C',source,...args],{encoding:'utf8'}).trim();
const revision=git('rev-parse','HEAD');
const base='233467e3290c6c44dfcc9ef76a8de47e4c9e8c9b';
if(mode==='stock'&&(revision!==base||git('diff','--','modules')))throw new Error('Stock source must be clean at pinned upstream base');
const alias={};
for(const name of await readdir(join(source,'modules'))){
 const entry=join(source,'modules',name,'src/index.ts');
 try{await stat(entry);alias[`@deck.gl/${name}`]=entry;}catch{}
}
await mkdir(join(root,'vendor/licenses'),{recursive:true});
alias['@deck.gl/core/arrow']=join(source,'modules/core/src/arrow/upstream-luma/arrow-converter.ts');
alias['@deck.gl/core/sql']=join(source,'modules/core/src/arrow/upstream-math/sql-parser.ts');
const outfile=join(root,`vendor/deck-${mode}.js`);
const result=await build({stdin:{contents:`export {Deck,MapView} from '@deck.gl/core'; export {ScatterplotLayer,PathLayer} from '@deck.gl/layers';`,resolveDir:source,sourcefile:'sample-entry.js',loader:'js'},absWorkingDir:source,plugins:[{name:'source-workspaces',setup(build){build.onResolve({filter:/^@deck\.gl\//},args=>alias[args.path]?{path:alias[args.path]}:undefined);}}],bundle:true,preserveSymlinks:true,format:'iife',globalName:'deck',platform:'browser',target:'es2022',tsconfigRaw:{compilerOptions:{target:'es2020',useDefineForClassFields:false,alwaysStrict:true}},minify:false,legalComments:'inline',define:{__VERSION__:JSON.stringify('10.0.0-rc.1'),'process.env.NODE_ENV':'"production"'},outfile,metafile:true});
const packages=new Map();
const inputs=[];
const included=new Set(Object.values(result.metafile.outputs).flatMap(output=>Object.entries(output.inputs).filter(([,value])=>value.bytesInOutput>0).map(([name])=>name)));
for(const input of Object.keys(result.metafile.inputs).sort()){
 if(input.startsWith('<')||input==='sample-entry.js')continue;
 const path=resolve(source,input);
 const body=await readFile(path);
 // Absolute paths never enter public manifests.
 const label=input.includes('node_modules/')?`node_modules/${input.split('node_modules/').at(-1)}`:relative(source,path);
 inputs.push({path:label,sha256:digest(body)});
 if(!input.includes('node_modules/')||!included.has(input))continue;
 let dir=dirname(await realpath(path));
 while(dir!==dirname(dir)){
  try{
   const pkg=JSON.parse(await readFile(join(dir,'package.json'),'utf8'));
   if(pkg.name&&pkg.version){packages.set(`${pkg.name}@${pkg.version}`,{dir,pkg});break;}
  }catch{}
  dir=dirname(dir);
 }
}
const deps=[];
for(const [name,{dir,pkg}] of [...packages].sort()){
 let licenseDir=dir;
 let licenseFiles=(await readdir(dir)).filter(file=>/^(licen[cs]e|copying|notice)(\.|$)/i.test(file));
 if(!licenseFiles.length){
  licenseDir=join(root,'scripts/license-overrides',pkg.name);
  try{licenseFiles=await readdir(licenseDir);}catch{throw new Error(`No license text found for ${name}`);}
 }
 const target=name.replace(/[^a-zA-Z0-9._-]/g,'_');
 await mkdir(join(root,'vendor/licenses',target),{recursive:true});
 for(const file of licenseFiles)if((await stat(join(licenseDir,file))).isFile())await copyFile(join(licenseDir,file),join(root,'vendor/licenses',target,file));
 deps.push({name:pkg.name,version:pkg.version,license:pkg.license,notices:licenseFiles.map(file=>`licenses/${target}/${file}`)});
}
await copyFile(join(source,'LICENSE'),join(root,'vendor/LICENSE-deck.gl'));
await copyFile(join(source,'yarn.lock'),join(root,'vendor/upstream-yarn.lock'));
let sourceDiff=execFileSync('git',['-C',source,'diff',base,'--','modules'],{encoding:'utf8'});
// New implementation files may not be committed during local verification.
for(const file of git('ls-files','--others','--exclude-standard','--','modules').split('\n').filter(Boolean)){
 try{sourceDiff+=execFileSync('git',['-C',source,'diff','--no-index','--','/dev/null',file],{encoding:'utf8'});}
 catch(error){if(error.status!==1)throw error;sourceDiff+=error.stdout;}
}
if(mode==='candidate')await writeFile(join(root,'candidate.patch'),sourceDiff);
await writeFile(join(root,`vendor/${mode}-manifest.json`),JSON.stringify({upstreamBase:base,sourceRevision:revision,sourcePatchSha256:digest(sourceDiff),esbuildVersion,bundleSha256:digest(await readFile(outfile)),dependencies:deps,inputs},null,2)+'\n');
console.log(`${mode}: ${inputs.length} input files; ${deps.length} attributed dependencies; ${digest(await readFile(outfile))}`);
