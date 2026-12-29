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
const check=(n,ok)=>{console.log((ok?"PASS ":"FAIL ")+n);if(!ok)process.exit(1);};
const opening=()=>w.document.body.classList.contains("opening");
check("popup: hidden until the saved settings are in place",opening());
(async()=>{await wait(100);const d=w.document;
 check("popup: shown once it's filled in",!opening()&&d.querySelectorAll("#watchlist li").length>0);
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
 process.exit(0)})();
