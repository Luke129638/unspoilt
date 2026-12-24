const fs=require("fs"),{JSDOM}=require("jsdom");
const E=require("path").join(__dirname,"..","extension")+"/";
const html=fs.readFileSync(E+"popup.html","utf8").replace(/<script[^>]*><\/script>/g,"");
const dom=new JSDOM(html,{runScripts:"outside-only",url:"chrome-extension://x/popup.html"});const w=dom.window;
const store={apiKey:"sk"};
w.chrome={storage:{local:{get:async d=>({...d,...store}),set:async p=>Object.assign(store,p)},onChanged:{addListener(){}}},
 runtime:{sendMessage:async m=>m.type==="suggest"?{keywords:["Grogu","Din Djarin"],franchise:["Star Wars"]}:null},
 tabs:{query:async()=>[{id:1}],sendMessage:async()=>({site:"youtube",hidden:3,checked:40,videos:5,bunker:true,checking:0})}};
w.eval(fs.readFileSync(E+"defaults.js","utf8"));w.eval(fs.readFileSync(E+"popup.js","utf8"));
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{await wait(100);const d=w.document;
 console.log("list:",d.querySelector("#watchlist").textContent.replace(/\s+/g," ").trim());
 console.log("stats:",d.querySelector("#stats").textContent);
 d.querySelector("#bunker").click();await wait(20);
 console.log("bunker saved:",store.bunker,"box on:",d.querySelector("#bunker-box").classList.contains("on"));
 d.querySelector("#new-title").value="The Mandalorian and Grogu";
 d.querySelector("#add-form").dispatchEvent(new w.Event("submit",{cancelable:true}));await wait(50);
 const f=store.watchlist[1];console.log("added:",f.title,"| kw:",f.keywords.join(", "),"| franchise:",f.franchise.join(", "));
 d.querySelectorAll("#watchlist .link")[1].click();
 const tas=d.querySelectorAll("#watchlist li")[1].querySelectorAll("textarea");tas[0].value="Grogu, Mando";
 d.querySelectorAll("#watchlist li")[1].querySelector(".editor > button").click();await wait(20);
 console.log("edited kw:",store.watchlist[1].keywords.join(", "));
 process.exit(await drafts()?1:0)})();

// The daily word-list refresh finishes while someone is using the popup.
async function drafts(){
 let fails=0;const check=(n,ok)=>{console.log((ok?"PASS ":"FAIL ")+n);if(!ok)fails++;};
 const w=new JSDOM(html,{runScripts:"outside-only",url:"chrome-extension://x/popup.html"}).window,d=w.document;
 const store={deviceId:"d",watchlist:[{title:"Film One",keywords:["one"],franchise:[],auto:{id:"film-one",keywords:["old"],franchise:[],checked:1}},{title:"Film Two",keywords:["two"],franchise:[]}]};
 w.chrome={storage:{local:{get:async x=>({...x,...store}),set:async p=>Object.assign(store,p)},onChanged:{addListener(){}}},runtime:{sendMessage:async()=>null},tabs:{query:async()=>[]}};
 let arrive;w.fetch=()=>new Promise(r=>{arrive=()=>r({ok:true,json:async()=>({id:"film-one",title:"Film One",keywords:["old","new"],franchise:[]})});});
 w.eval(fs.readFileSync(E+"defaults.js","utf8"));w.eval(fs.readFileSync(E+"popup.js","utf8"));await wait(50);
 const row=(t)=>[...d.querySelectorAll("#watchlist li")].find(li=>li.querySelector(".film").textContent.startsWith(t));
 const box=(t)=>row(t).querySelector("textarea");
 row("Film Two").querySelector(".remove").click();await wait(20);
 row("Film One").querySelector(".link").click();box("Film One").focus();box("Film One").value="one, half typ";box("Film One").setSelectionRange(5,5);
 arrive();await wait(50);
 check("popup: the refresh arrived",store.watchlist[0].auto.keywords.includes("new"));
 check("popup: a film removed during the refresh stays removed",store.watchlist.length===1);
 check("popup: the open editor stays open with its words",!row("Film One").querySelector(".editor").hidden&&box("Film One").value==="one, half typ");
 check("popup: typing carries on in the same place",d.activeElement===box("Film One")&&box("Film One").selectionStart===5);
 check("popup: its button still says Close",row("Film One").querySelector(".link").textContent==="Close");
 row("Film One").querySelector(".editor > button").click();await wait(20);
 check("popup: Save words closes the editor and keeps the new list",row("Film One").querySelector(".editor").hidden&&store.watchlist[0].keywords[1]==="half typ"&&store.watchlist[0].auto.keywords.includes("new"));
 return fails;
}
