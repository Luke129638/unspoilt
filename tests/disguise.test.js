// Spoilers people disguise to get past filters, and ordinary comments that must stay visible.
global.self = global; require("../extension/defaults.js");
const f = [{ title: "Avengers: Doomsday", keywords: ["Doomsday", "Doctor Doom", "Thor", "Hemsworth"], franchise: ["Marvel"] }];
let fails = 0; const check = (n, c) => { if (!c) { fails++; console.log("FAIL " + n); } };
for (const t of ["d00msday is wild", "D O O M S D A Y", "d.o.o.m.s.d.a.y", "doooomsday", "ꓓoomsday", "𝐃𝐨𝐨𝐦𝐬𝐝𝐚𝐲 hype", "dооmsday", "Dooms\u200bday", "doom$day", "dommsday leak", "Hemswoth was great", "avengersdoomsday omg", "#Avengers_Doomsday", "Thor's hammer", "hemsworths best", "Dóctor Dööm"]) check("caught: " + t, unspoiltKeywordVerdict(t, f).spoiler);
for (const t of ["wow!! so good", "I love this 100%", "domestic day out", "author unknown", "thorough review", "привет тор", "he said 3 times", "cooool", "hi 1 2 3 go", ""]) check("left alone: " + t, !unspoiltKeywordVerdict(t, f).spoiler);
for (const t of ["he dies at the end", "I cried when he left", "post-credit scene omg", "the twist though", "can't believe she did that", "who else noticed his brother"]) check("spoiler talk: " + t, unspoiltSpoilerTalk(t));
for (const t of ["great edit", "what song is this", "so hyped", "where can I watch", "love this trailer", "first", "is this out in the UK"]) check("not spoiler talk: " + t, !unspoiltSpoilerTalk(t));
console.log(fails ? fails + " FAILED" : "All disguise checks passed"); process.exit(fails ? 1 : 0);
