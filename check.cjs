const assert=require('node:assert/strict');
let cached,rows=['a','b'].map(accountId=>({accountId,name:'Ví dụ',grade:'10'}));
const fetch=async(url,opts)=>{
  assert.equal(url,'https://example.invalid/');
  assert.equal(opts.method,'POST');
  assert.deepEqual(JSON.parse(opts.body),{action:'get3DClassroomSync',pin:'demo',rosterOnly:true});
  return Response.json({ok:true,students:rows});
};
const db={prepare:()=>({bind(k,v){this.v=v;return this},first:()=>cached,run(){cached={v:this.v,updated_at:Date.now()}},all:()=>({results:[]})})};
const src=require('fs').readFileSync('src/worker.js','utf8').split('export default')[0];
const get=Function('fetch',src+';return getStudents')(fetch);
const env={DB:db,TRABAI_URL:'https://example.invalid/',TRABAI_PIN:'demo'};
(async()=>{
 const {students}=await get(env,true);
 assert.equal(students.length,2);
 assert.notEqual(students[0].name,students[1].name);
 rows.reverse();
 assert.deepEqual((await get(env,true)).students.reverse(),students);
 rows=[rows[0],rows[0]];
 const fallback=await get(env,true);
 assert.match(fallback.warning,/trùng/);
 assert.equal(fallback.students.length,2);
})();
