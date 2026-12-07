const {_electron}=require('playwright'),path=require('path'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{const root=path.resolve(process.argv[2]||'.');const profileDir=path.resolve('diagnostics/subgen-download-test-profile-'+Date.now());fs.mkdirSync(profileDir,{recursive:true});const app=await _electron.launch({executablePath:process.env.MLA_TEST_EXECUTABLE||require('electron'),args:[root],env:{...process.env,MLA_USER_DATA_DIR:profileDir}});try{const page=await app.firstWindow();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));await app.evaluate(({app},payload)=>{const req=process.mainModule.require('node:module').createRequire(payload.root+'/package.json');const db=new (req(payload.root+'/dist/database/database.js').DatabaseClient)(req('node:path').join(app.getPath('userData'),'mla-plus.db'));db.upsertMovie({id:'download-test',title:'Download test',videoId:'TEST-001',sourcePath:'C:/synthetic-test.mp4',folderPath:'C:/',libraryMode:'normal',year:2026,resolution:'1080p',posterUrl:null,posterSource:'none',actresses:[],keywords:[]});db.close();const fs=req('node:fs');const xxlDir=req('node:path').join(app.getPath('userData'),'subgen-xxl');fs.mkdirSync(xxlDir,{recursive:true});fs.writeFileSync(req('node:path').join(xxlDir,'Faster-Whisper-XXL.exe'),'stub');const helper=req(payload.root+'/dist/services/subgenXxlRuntime.cjs');const downloader=req(payload.root+'/dist/services/subgenModelDownload.cjs');global.downloadCalls=0;global.downloadReady=false;helper.checkModel=(_,model)=>({model,available:global.downloadReady,modelPath:global.downloadReady?'C:/synthetic-model':null,message:global.downloadReady?null:'Not downloaded'});downloader.downloadModel=async()=>{global.downloadCalls++;if(global.downloadCalls===1)throw Error('Synthetic connection failure');global.downloadReady=true;return{modelDir:'C:/synthetic-model',totalBytes:1024}};},{root});
await page.reload();
// Wait for the Subtitles nav button to become enabled (movies loaded).
await page.getByRole('button',{name:'Subtitles',exact:true}).click();
// GenerationCenter shows the model download UI inline (no modal).
await page.getByRole('button',{name:'Download medium',exact:true}).click();
// First download attempt fails — error message appears in the callout.
await page.getByText(/Synthetic connection failure/).first().waitFor();
assert.equal(await app.evaluate(()=>global.downloadCalls),1);
// Retry — second call succeeds, model becomes ready.
await page.getByRole('button',{name:'Download medium',exact:true}).click();
await page.getByText('medium ready',{exact:true}).waitFor();
assert.equal(await app.evaluate(()=>global.downloadCalls),2);
assert.deepEqual(errors,[]);
console.log(JSON.stringify({oneClickStartsDownload:true,startupErrorVisible:true,retryWorks:true,consoleErrors:0,networkStubbed:true}));}finally{await app.close()}})().catch(e=>{console.error(e);process.exitCode=1});
