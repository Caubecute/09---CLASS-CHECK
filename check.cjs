const assert=require('node:assert/strict');
let cached,rows=['a','b'].map(accountId=>({accountId,name:'Ví dụ',grade:'10'}));
const fetch=async(url,opts)=>{
  assert.equal(url,'https://example.invalid/');
  assert.equal(opts.method,'POST');
  assert.deepEqual(JSON.parse(opts.body),{action:'get3DClassroomSync',pin:'demo',rosterOnly:true});
  return Response.json({ok:true,students:rows});
};
const db={prepare:()=>({bind(k,v){this.v=v;return this},first:()=>cached,run(){cached={v:this.v,updated_at:Date.now()}},all:()=>({results:[]})})};
// Nối các mô-đun cục bộ của worker vào một đoạn mã, mỗi mô-đun giữ phạm vi biến riêng.
const read=f=>require('fs').readFileSync('src/'+f,'utf8');
const inline=f=>{const t=read(f),names=[...t.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(x=>x[1]).join();return 'const {'+names+'}=(()=>{'+t.replace(/^export /gm,'')+'\nreturn {'+names+'}})();'};
const src=read('worker.js').split('export default')[0].replace(/^import \{[^}]*\} from '\.\/([\w-]+\.js)';\r?$/gm,(_,f)=>inline(f));
const get=Function('fetch',src+';return getStudents')(fetch);
const env={DB:db,TRABAI_URL:'https://example.invalid/',TRABAI_PIN:'demo'};
(async()=>{
 const {students}=await get(env,true);
 assert.equal(students.length,2);
 assert.notEqual(students[0].name,students[1].name);
 rows.reverse();
 assert.deepEqual((await get(env,true)).students.reverse(),students);
 const pair=rows;
 rows=[pair[0]];assert.equal((await get(env,true)).students.length,1);
 rows=[pair[0],{...pair[1],accountId:'c'}];
 const added=await get(env,true);
 assert.ok(!students.some(s=>s.name===added.students[1].name));
 rows=[rows[0],rows[0]];
 const fallback=await get(env,true);
 assert.match(fallback.warning,/trùng/);
 assert.equal(fallback.students.length,2);
})();

const sql=new (require('node:sqlite').DatabaseSync)(':memory:');
const DB={
  prepare(query,args=[]){return {
    bind(...values){return DB.prepare(query,values)},
    all(){return {results:sql.prepare(query).all(...args),meta:{changes:sql.prepare('SELECT changes() AS n').get().n}}},
    first(){return sql.prepare(query).get(...args)}
  }},
  batch(stmts){
    sql.exec('BEGIN');
    try {const res=stmts.map(s=>s.all());sql.exec('COMMIT');return res}
    catch(e){sql.exec('ROLLBACK');throw e}
  }
};
(async()=>{
 const logs=[1,2].map(id=>({id,student:'From sheet',date:'2026-02-02'}));
 const api=Function('fetch',src+';return {ensureSchema,saveRecords,importLegacy,reviewDuplicates,archiveDuplicate,api}')(async()=>Response.json({publicLogs:logs}));
 const env={DB,EDUCHECK_URL:'https://example.invalid/'};
 const one={id:'r1',student:'Demo',date:'2026-02-01'};
 const save=(rows,teacher=false)=>api.saveRecords(env,rows,teacher);
 const schema=require('fs').readFileSync('schema.sql','utf8').replace(/^  student_key .*$/m,'');
 sql.exec(schema);
 sql.exec("INSERT INTO records(id,date,student) VALUES('old','2026-02-01','Old'),('old2','2026-02-01','Old')");
 await api.ensureSchema(env);
 assert.ok((await save([{...one,student:' OLD '}]))[0].duplicate);
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM records").get().n,2);
 const result=await save([one,{...one,id:'r2',student:' DEMO '},{...one,student:'Other'}]);
 assert.ok(result[0].ok && result[1].duplicate && result[2].duplicate);
 assert.ok((await save([{...one,note:'edit'}]))[0].ok);
 assert.ok(!(await save([{...one,student:'Other'}]))[0].ok);
 assert.ok((await save([{...one,state:'final'}],true))[0].ok);
 assert.ok((await save([one]))[0].locked);
 assert.ok((await save([{...one,id:'next',date:'2026-02-02'}]))[0].ok);
 const race=await Promise.all(Array.from({length:10},(_,i)=>save([
  {...one,id:'race'+i,student:i%2?'  Trần   An ':'TRẦN AN'.normalize('NFD')},
  {...one,id:'solo'+i,student:'Solo'+i}
 ])));
 assert.equal(race.filter(([r])=>r.ok).length,1);
 assert.equal(race.filter(([r])=>r.duplicate).length,9);
 assert.ok(race.every(([,r])=>r.ok));
 const cache=sql.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES('students-v2',?)");
 cache.run(JSON.stringify([{name:'An [1]',accountId:'a'},{name:'An [2]',accountId:'b'}]));
 assert.ok((await save(['a','b'].map((id,i)=>({...one,id,student:'An ['+(i+1)+']',accountId:id})))).every(x=>x.ok));
 cache.run(JSON.stringify([{name:'New',accountId:'a'}]));
 assert.ok((await save([{...one,id:'new',student:'New',accountId:'a'}]))[0].duplicate);
 assert.equal((await api.importLegacy(env)).imported,1);
 assert.equal((await api.importLegacy(env)).imported,0);
 const url=new URL('https://test.invalid/api/teacher/duplicates?month=2026-02');
 env.TEACHER_PASS='test';
 assert.equal((await api.api(new Request(url),env,url)).status,401);
 const review=()=>api.reviewDuplicates(env,'2026-02');
 const [keep,remove]=(await review()).pairs[0];
 await assert.rejects(api.archiveDuplicate(env,{keep,remove:{...remove,note:'outdated'},reason:'sample'}));
 assert.equal((await review()).pairs.length,1);
 await api.archiveDuplicate(env,{keep,remove,reason:'same attendance'});
 const done=await review();
 assert.equal(done.pairs.length,0);
 assert.deepEqual(JSON.parse(done.history[0].original),{...remove});
 assert.equal(done.history[0].kept,keep.id);
 await assert.rejects(api.archiveDuplicate(env,{keep,remove,reason:'again'}));
 console.log('PASS teacher-only archive, original preserved, stale comparison rejected');
 console.log('PASS migration, legacy duplicates, import, homonyms, account, edit, lock and 10 concurrent batches');
})();
