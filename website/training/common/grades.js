/* The grades as the apps use them, from the master conversions in
   common/grade-conversions.js, which has to be loaded first. Only ever how a grade
   reads - a session stores its grade in one system. */

// Bouldering, a row per V grade, for the table on Logs, which has no VB
var boulderGradeTable = gradeConversions.boulder.filter(row => row.v !== "VB")
    .map(row => ({ "v" : row.v, "font" : row.font[0], "brit" : row.british }));

/* Font one grade at a time, its plus grades too, each with the V grade it counts
   as - two Font grades can share one. A boulder is kept in whichever it was
   logged in. */
var fontBoulderTable = gradeConversions.boulder.flatMap(row => row.font.map(font => ({ "font" : font, "v" : row.v })));
var fontBoulderOrder = fontBoulderTable.map(row => row.font);
var vBoulderOrder = gradeConversions.boulder.map(row => row.v);

// A boulder grade as V, however it was logged - f6B+ is V4 - or "" for neither
function boulderV(grade){
    if(vBoulderOrder.includes(grade)){ return grade; }
    let row = fontBoulderTable.find(each => each.font === grade);
    return row ? row.v : "";
}

// And as Font: a V grade as the first Font grade that counts as it
function boulderFont(grade){
    if(fontBoulderOrder.includes(grade)){ return grade; }
    let row = fontBoulderTable.find(each => each.v === grade);
    return row ? row.font : "";
}

// V0 as 0 and so on, VB -1, anything else -2: to compare boulders logged in either
function boulderNumber(grade){
    let v = boulderV(grade);
    return v === "" ? -2 : v === "VB" ? -1 : Number(v.slice(1));
}

// The easiest V grade with the same British one: V8 is 6b, as V7 is
function boulderStep(grade){
    let v = boulderV(grade);
    let row = gradeConversions.boulder.find(each => each.v === v);
    return row ? gradeConversions.boulder.find(each => each.british === row.british).v : "";
}

function boulderBritish(grade){
    let v = boulderV(grade);
    let row = gradeConversions.boulder.find(each => each.v === v);
    return row ? row.british : grade;
}

/* The gym session's sport ladder: French, as a UK wall labels its routes, and
   all on the progress page's sport ladder. With "split out low grades" on, 4 to
   5+ are 4a to 5c, as the chart counts them - see ukc.sportGrade. "Show plus
   grades" adds 6a+ after 6a and so on; there is no 9c+. */
var gymSportLow = ["4", "4+", "5", "5+"];
var gymSportLowSplit = ["4a", "4b", "4c", "5a", "5b", "5c"];
var gymSportHigher = ["6a", "6b", "6c", "7a", "7b", "7c", "8a", "8b", "8c", "9a", "9b", "9c"];
var gymSportHigherPlus = gymSportHigher.flatMap(grade => grade === "9c" ? [grade] : [grade, grade + "+"]);
// all of them in one order, to find the hardest of a session with any in it
var gymSportOrder = ["4", "4a", "4b", "4+", "4c", "5", "5a", "5b", "5+", "5c"].concat(gymSportHigherPlus);

// Routes, a row per British grade, each other system as the range it spans, or its names where it has none
function nameSpan(names){
    return names.length > 1 ? [names[0], names[names.length - 1]] : names[0];
}
var routeGradeTable = gradeConversions.trad.filter(row => row.ranges)
    .map(row => Object.assign({ "uk" : row.british, "tech" : row.tech },
        Object.fromEntries(Object.keys(row.names).map(system => [system, nameSpan(row.names[system])])), row.ranges));

// easiest first
var tradLadder = gradeConversions.trad.map(row => row.british);
var sportLadder = ["4", "4+", "5", "5+", "6a", "6a+", "6b", "6b+", "6c", "6c+",
    "7a", "7a+", "7b", "7b+", "7c", "7c+", "8a", "8a+", "8b", "8b+", "8c", "8c+",
    "9a", "9a+", "9b", "9b+", "9c"];

/* The system each kind of grade is shown in, picked on the Profile page. Only ever
   how a grade reads: a climb is kept in the one it was logged in. */

// The name each British grade is shown by, by system: { "uiaa" : { "M" : "I", … }, … }
var tradSystems = {};
gradeConversions.trad.forEach(row => Object.keys(row.names).forEach(system => {
    tradSystems[system] = Object.assign(tradSystems[system] || {}, { [row.british] : row.names[system][0] });
}));

// The British grade a trad name in another system is read as, null for none
function britishFrom(system, name){
    let row = gradeConversions.trad.find(each => (each.names[system] || []).includes(name));
    return row ? row.british : null;
}

// And a French sport grade as British: a wall's 4 to 5+ as the easiest each stands for
function britishFromSport(grade){
    return britishFrom("french", (gradeConversions.wall[grade] || [grade])[0]);
}

// The British grade whose name in a system this one takes: a half step with none of its own, the one below's
function tradStep(system, grade){
    let names = tradSystems[system];
    let rung = tradLadder.indexOf(grade);
    if(!names || rung === -1){ return grade; }
    while(!names[tradLadder[rung]]){ rung--; }
    return tradLadder[rung];
}

function tradName(system, grade){
    return tradSystems[system] ? tradSystems[system][tradStep(system, grade)] || grade : grade;
}

// The name each French grade is shown by, by system, as tradSystems
var sportSystems = {};
gradeConversions.sport.forEach(row => ["yds", "australian"].filter(system => row.names[system]).forEach(system => {
    sportSystems[system] = Object.assign(sportSystems[system] || {}, { [row.french] : row.names[system][0] });
}));
Object.values(sportSystems).forEach(names => Object.keys(gradeConversions.wall).forEach(grade => {
    names[grade] = names[gradeConversions.wall[grade].slice(-1)[0]];
}));

// The French grade whose name this one takes: 6c+ has no Ewbank of its own, so 6c's
function sportStep(grade){
    let names = sportSystems[gradeChoice("sport")];
    let rung = sportLadder.indexOf(grade);
    if(!names || names[grade] || rung === -1){ return grade; }
    while(rung > 0 && !names[sportLadder[rung]]){ rung--; }
    return sportLadder[rung];
}

function sportName(grade){
    let names = sportSystems[gradeChoice("sport")];
    return names ? names[sportStep(grade)] || grade : grade;
}

// standard is the one until another is picked
var gradeChoices = {
    "boulder" : { "key" : "progressBoulderGrades", "title" : "Bouldering", "standard" : "hueco", "systems" : { "british" : "British", "font" : "Font", "hueco" : "Hueco (V)" } },
    "sport"   : { "key" : "sportGradeSystem", "title" : "Sport", "standard" : "french", "systems" : { "french" : "French", "yds" : "YDS", "australian" : "Ewbank" } },
    "trad"    : { "key" : "tradGradeSystem", "title" : "Trad", "standard" : "british", "systems" : { "british" : "British", "uiaa" : "UIAA", "french" : "French", "yds" : "YDS", "norwegian" : "Norwegian", "saxon" : "Saxon", "australian" : "Ewbank", "brazilian" : "Brazilian" } }
};

function gradeChoice(kind){
    let { key, systems, standard } = gradeChoices[kind];
    let saved = localStorage.getItem(key);
    return systems[saved] ? saved : standard;
}

function keepGradeChoice(kind, system){
    try { localStorage.setItem(gradeChoices[kind].key, system); } catch(err){ /* only a preference */ }
    if(typeof syncSoon === "function"){ syncSoon(); }
}

// A grade in the system picked; a boulder's as Font or V is converted by boulderChartGrade()
function gradeName(kind, grade){
    if(kind === "boulder" && gradeChoice("boulder") === "british"){ return boulderBritish(grade); }
    if(kind === "sport"){ return sportName(grade); }
    if(kind === "trad"){ return tradName(gradeChoice("trad"), grade); }
    return grade;
}

// Rows for a ladder's app.grades, none in French, which needs no other name
function sportGradeRows(){
    return gradeChoice("sport") === "french" ? [] : gymSportOrder.map(grade => ({ "key" : grade, "french" : grade, "sport" : sportName(grade), "system" : "sportNamed" }));
}

// data-change names what the page does with the pick
function gradePicker(kind, legend, change){
    let { systems } = gradeChoices[kind];
    let picked = gradeChoice(kind);
    return `<fieldset class="setting-group">
        <legend>${legend}</legend>
        <div class="picker" role="radiogroup" aria-label="${legend}">${Object.keys(systems).map(system => `
            <input type="radio" name="${kind}ChartGrades" class="nice-radios" id="${kind}ChartGrades-${system}" value="${system}" data-kind="${kind}" data-change="${change}"${system === picked ? " checked" : ""} />
            <label for="${kind}ChartGrades-${system}">${systems[system]}</label>`).join("")}
        </div>
    </fieldset>`;
}

// A grade's colour band. Trad is banded on its own terms, not lined up with sport.
var gradeBands = (function(){
    const bands = [
        { "cls" : "band-easy",   "name" : "Easy" },
        { "cls" : "band-medium", "name" : "Medium" },
        { "cls" : "band-hard",   "name" : "Hard" },
        { "cls" : "band-vhard",  "name" : "Very hard" }
    ];

    function boulder(grade){
        let rung = boulderNumber(grade);
        return bands[rung >= 8 ? 3 : rung >= 5 ? 2 : rung >= 3 ? 1 : 0];
    }

    // off the ladder counts as very hard, except a gym's split 4a to 5c
    function sport(grade){
        if(/^[3-5][abc]?\+?$/.test(grade)){ return bands[0]; }
        let rung = sportLadder.indexOf(grade);
        if(rung === -1 || rung >= sportLadder.indexOf("7b")){ return bands[3]; }
        return bands[rung >= sportLadder.indexOf("6c") ? 2 : rung >= sportLadder.indexOf("6a") ? 1 : 0];
    }

    function trad(grade){
        let rung = tradLadder.indexOf(grade);
        return bands[rung >= tradLadder.indexOf("E4") ? 3 : rung >= tradLadder.indexOf("E1") ? 2
            : rung >= tradLadder.indexOf("MVS") ? 1 : 0];
    }

    return { "bands" : bands, "boulder" : boulder, "sport" : sport, "trad" : trad };
})();
