const {_electron}=require('playwright'),path=require('path'),fs=require('fs'),os=require('os'),assert=require('node:assert/strict');
(async()=>{const root=path.resolve(process.argv[2]||'.');fs.rmSync(path.resolve('diagnostics/srt-translate-profile'),{recursive:true,force:true});const app=await _electron.launch({executablePath:process.env.MLA_TEST_EXECUTABLE||require('electron'),args:[root],env:{...process.env,MLA_USER_DATA_DIR:path.resolve('diagnostics/srt-translate-profile')}});try{const page=await app.firstWindow();page.setDefaultTimeout(8000);const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('pageerror',e.message)});
// Real .srt fixture on disk plus a DB subtitle record pointing at it.
const srtDir=fs.mkdtempSync(path.join(os.tmpdir(),'mla-srt-translate-'));const srtPath=path.join(srtDir,'synthetic-test.ja.srt');fs.writeFileSync(srtPath,['1','00:00:01,000 --> 00:00:02,000','こんにちは','','2','00:00:03,000 --> 00:00:04,000','zwei',''].join('\r\n'));
// getMovie() refuses movies whose source file is missing, so create a real
// (empty) video file for the fixture.
const videoPath=path.join(srtDir,'synthetic-test.mp4');fs.writeFileSync(videoPath,'');
const seedResult=await app.evaluate(({app},payload)=>{const req=process.mainModule.require('node:module').createRequire(payload.root+'/package.json');let seed='ok';const db=new (req(payload.root+'/dist/database/database.js').DatabaseClient)(req('node:path').join(app.getPath('userData'),'mla-plus.db'));try{db.upsertMovie({id:'translate-test',title:'Translate fixture',videoId:'TEST-009',sourcePath:payload.videoPath,folderPath:payload.srtDir,libraryMode:'normal',year:2026,resolution:'1080p',posterUrl:null,posterSource:'none',actresses:[],keywords:[]});db.upsertSubtitle('translate-test',payload.srtPath,'ja');}catch(e){seed='ERR '+e.message;}
db.close();
// Stub the offline engine and mark the model available so no network or
// model download happens; main.ts shares this exact module object.
const engine=req(payload.root+'/dist/services/srtTranslateEngine.cjs');engine.checkModel=()=>({available:true,modelPath:'C:/synthetic-translate-model',message:null});engine.translateSrt=async({srtContent,onProgress})=>{const cues=engine.parseSrt(srtContent);let i=0;for(const cue of cues){i++;onProgress&&onProgress({cueIndex:i,totalCues:cues.length,percent:Math.round(i/cues.length*100)});cue.text=`[EN] ${cue.text}`;}return{srtContent:engine.serializeSrt(cues),cueCount:cues.length,sourceLanguage:'ja'};};
return seed;},{root,srtPath,srtDir,videoPath});
assert.equal(seedResult,'ok','seeding failed: '+seedResult);
await page.reload();await page.getByRole('button',{name:'Sub-Gen',exact:true}).click();if(await page.getByRole('button',{name:'Got it',exact:true}).count())await page.getByRole('button',{name:'Got it',exact:true}).click();
// The seeded title already has subtitles, so switch the status filter to show it.
await page.getByRole('combobox').first().selectOption('ready');
await page.getByRole('button',{name:/Translate fixture/}).click();
await page.getByRole('combobox').nth(5).selectOption('en');
await page.getByRole('button',{name:/Translate to English/}).click();
const expectedEn=path.join(srtDir,'synthetic-test.ja.en.srt');
await page.getByText(/Translated 2 cues to en/).waitFor();
assert.ok(fs.existsSync(expectedEn),'translated file missing');
const translated=fs.readFileSync(expectedEn,'utf8');assert.match(translated,/\[EN\] こんにちは/);assert.match(translated,/00:00:01,000 --> 00:00:02,000/,'timestamps preserved');
// Original untouched.
assert.ok(!fs.readFileSync(srtPath,'utf8').includes('[EN]'),'source modified');
// DB now lists both subtitle languages.
const subs=await app.evaluate(({app},payload)=>{const req=process.mainModule.require('node:module').createRequire(payload.root+'/package.json');const db=new (req(payload.root+'/dist/database/database.js').DatabaseClient)(req('node:path').join(app.getPath('userData'),'mla-plus.db'));const movie=db.getMovie('translate-test');const out=movie.subtitles.map(s=>s.language).sort();db.close();return out;},{root,srtPath});
assert.deepEqual(subs,['en','ja']);
assert.deepEqual(errors,[]);await page.screenshot({path:path.resolve('diagnostics/srt-translate.png')});console.log(JSON.stringify({translateRuns:true,fileWritten:true,timestampsPreserved:true,sourceUntouched:true,dbLanguages:true,consoleErrors:0}));
fs.rmSync(srtDir,{recursive:true,force:true});}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});
